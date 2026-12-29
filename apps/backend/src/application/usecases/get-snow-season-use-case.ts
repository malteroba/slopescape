import type { SnowHistory, SnowStation } from '@/application/ports/snow-history';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { SnowRatings } from '@/application/services/snow-ratings';
import type { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import type { GeoPoint } from '@/domain/bounding-box';
import { SkiAreaNotFoundError, SnowRatingsNotReadyError, WeatherUnavailableError } from '@/domain/errors';
import { distanceKm } from '@/domain/geo-distance';
import type { NearbySnowMeasurement } from '@/domain/snow-depth';
import {
    type SnowSeason,
    type UsualSeason,
    currentSeason,
    differenceOf,
    firstSeasonDay,
    hasCurrentDepths,
    usualSeason,
} from '@/domain/snow-season';

/** Stations at this distance and height can stand in for each other. */
const NEARBY_KM = 30;
const SIMILAR_HEIGHT_M = 250;
/**
 * The past winters of another station stand for those of the shown one only if both differ by no more: then the usual depths of most
 * stations differ by less than a quarter (ADR-0054).
 */
const MAX_DIFFERENCE = 0.35;

export interface NearbySnowStation {
    readonly station: SnowStation;
    /** From the centre of the lifts. */
    readonly distanceKm: number;
}

export interface StationSeason extends NearbySnowStation {
    readonly season: SnowSeason;
    /** Missing if there are too few past winters here and at the stations nearby that are comparable. */
    readonly usual?: UsualSeason & {
        /** Where they were measured, if not at the same station. */
        readonly substitute?: NearbySnowStation;
    };
}

/** The snow depth through the season in a ski area (FR-SNOW-004). */
export class GetSnowSeasonUseCase {
    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly ratings: Pick<SnowRatings, 'isReady' | 'stations'>,
        private readonly history: Pick<SnowHistory, 'stations' | 'depthsByDay'>,
        private readonly snowDepth: Pick<GetSnowDepthUseCase, 'execute'>,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * This winter at the station whose current snow depth stands for the ski area, with the past winters there or, if they are too few, at
     * a comparable station. Without a current snow depth both of the nearest station at the height of the runs, preferably one that
     * still measures; `undefined` if there is none either.
     *
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     * @throws SnowRatingsNotReadyError after the start, until the stations are known.
     */
    execute(id: string): StationSeason | undefined {
        const area = this.index.current().byId.get(id);
        if (!area) throw new SkiAreaNotFoundError(id);
        // not the same as no station: a page opened before the start still shows the rating
        if (!this.ratings.isReady) throw new SnowRatingsNotReadyError();
        const now = new Date(this.now());
        const shown = this.shownStation(id);
        if (shown) return this.seasonOf(shown, area.anchor, now);
        return area.runElevationM === undefined ? undefined : this.nearestSeason(area.anchor, area.runElevationM, now);
    }

    private seasonOf(shown: NearbySnowStation, anchor: GeoPoint, now: Date): StationSeason {
        const depths = this.depthsOf(shown, now);
        const found = { ...shown, season: currentSeason(depths, now) };
        const usual = usualSeason(depths, now);
        if (usual) return { ...found, usual };
        const { location, elevationM } = shown.station;
        let best: { readonly difference: number; readonly usual: StationSeason['usual'] } | undefined;
        for (const { station } of this.stationsNear(location, elevationM)) {
            const others = this.depthsOf({ station }, now);
            const difference = differenceOf(depths, others);
            if (difference === undefined || difference > (best?.difference ?? MAX_DIFFERENCE)) continue;
            const past = usualSeason(others, now);
            if (!past) continue;
            best = { difference, usual: { ...past, substitute: { station, distanceKm: distanceKm(anchor, station.location) } } };
        }
        return { ...found, ...(best && { usual: best.usual }) };
    }

    private nearestSeason(anchor: GeoPoint, elevationM: number, now: Date): StationSeason | undefined {
        let closed: StationSeason | undefined;
        for (const candidate of this.stationsNear(anchor, elevationM)) {
            const depths = this.depthsOf(candidate, now);
            const usual = usualSeason(depths, now);
            if (!usual) continue;
            const found = { ...candidate, season: currentSeason(depths, now), usual };
            if (hasCurrentDepths(found.season)) return found;
            closed ??= found;
        }
        return closed;
    }

    /** With enough past winters, the best in distance and height first. */
    private stationsNear(place: GeoPoint, elevationM: number): NearbySnowStation[] {
        return this.ratings.stations
            .map((station) => ({ station, distanceKm: distanceKm(place, station.location) }))
            .map((near) => ({ ...near, heightM: Math.abs(near.station.elevationM - elevationM) }))
            .filter((near) => near.distanceKm <= NEARBY_KM && near.heightM <= SIMILAR_HEIGHT_M)
            .map((near) => ({ ...near, difference: Math.hypot(near.distanceKm / NEARBY_KM, near.heightM / SIMILAR_HEIGHT_M) }))
            .sort((a, b) => a.difference - b.difference);
    }

    private shownStation(id: string): NearbySnowStation | undefined {
        try {
            const [shown] = this.snowDepth.execute(id);
            const station = shown && this.history.stations().find((other) => isSameStation(other, shown));
            return station && { station, distanceKm: shown.distanceKm };
        } catch (error) {
            // the past winters are known all the same
            if (error instanceof WeatherUnavailableError) return undefined;
            throw error;
        }
    }

    private depthsOf({ station }: Pick<NearbySnowStation, 'station'>, now: Date): Map<string, number> {
        return this.history.depthsByDay(station.id, firstSeasonDay(now));
    }
}

const isSameStation = (a: SnowStation, b: NearbySnowMeasurement): boolean =>
    a.station === b.station &&
    a.provider.name === b.provider.name &&
    a.elevationM === b.elevationM &&
    a.location.lon === b.location.lon &&
    a.location.lat === b.location.lat;
