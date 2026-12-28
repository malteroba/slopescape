import type { SnowHistory, SnowStation } from '@/application/ports/snow-history';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { SnowRatings } from '@/application/services/snow-ratings';
import type { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { SkiAreaNotFoundError, SnowRatingsNotReadyError, WeatherUnavailableError } from '@/domain/errors';
import { distanceKm } from '@/domain/geo-distance';
import type { NearbySnowMeasurement } from '@/domain/snow-depth';
import { NEARBY_KM, SIMILAR_HEIGHT_M } from '@/domain/snow-reliability';
import { type SnowSeason, describeSeason, firstSeasonDay, hasCurrentDepths } from '@/domain/snow-season';

export interface StationSeason {
    readonly season: SnowSeason;
    readonly station: SnowStation;
    /** From the centre of the lifts. */
    readonly distanceKm: number;
}

/** The snow depth through the season that explains the snow reliability of a ski area (FR-SNOW-004): that of one station. */
export class GetSnowSeasonUseCase {
    constructor(
        private readonly index: Pick<SkiAreaIndex, 'current'>,
        private readonly ratings: Pick<SnowRatings, 'isReady' | 'stations'>,
        private readonly history: Pick<SnowHistory, 'depthsByDay'>,
        private readonly snowDepth: Pick<GetSnowDepthUseCase, 'execute'>,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Of a station whose current snow depth is shown for the ski area, whatever its height, so that both fit together, else of another one
     * at the height of the runs. Each time the nearest in distance and height, preferably one that still measures; `undefined` without a suitable one.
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
        const { anchor, runElevationM } = area;
        if (runElevationM === undefined) return undefined;
        const now = new Date(this.now());
        const shown = this.shownStations(id);
        const candidates = this.ratings.stations
            .map((station) => {
                const km = distanceKm(anchor, station.location);
                const heightM = Math.abs(station.elevationM - runElevationM);
                return {
                    station,
                    distanceKm: km,
                    isShown: shown.some((other) => isSameStation(station, other)),
                    isSimilar: km <= NEARBY_KM && heightM <= SIMILAR_HEIGHT_M,
                    difference: Math.hypot(km / NEARBY_KM, heightM / SIMILAR_HEIGHT_M),
                };
            })
            .filter(({ isShown, isSimilar }) => isShown || isSimilar)
            .sort((a, b) => Number(b.isShown) - Number(a.isShown) || a.difference - b.difference);
        let closed: StationSeason | undefined;
        for (const candidate of candidates) {
            const season = describeSeason(this.history.depthsByDay(candidate.station.id, firstSeasonDay(now)), now);
            if (!season) continue;
            const found = { season, station: candidate.station, distanceKm: candidate.distanceKm };
            if (hasCurrentDepths(season)) return found;
            closed ??= found;
        }
        return closed;
    }

    private shownStations(id: string): NearbySnowMeasurement[] {
        try {
            return this.snowDepth.execute(id);
        } catch (error) {
            // the past winters are known all the same
            if (error instanceof WeatherUnavailableError) return [];
            throw error;
        }
    }
}

const isSameStation = (a: SnowStation, b: NearbySnowMeasurement): boolean =>
    a.station === b.station && a.provider.name === b.provider.name && a.elevationM === b.elevationM;
