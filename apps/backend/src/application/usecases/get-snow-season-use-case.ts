import type { SnowHistory, SnowStation } from '@/application/ports/snow-history';
import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { SnowRatings } from '@/application/services/snow-ratings';
import { SkiAreaNotFoundError } from '@/domain/errors';
import { distanceKm } from '@/domain/geo-distance';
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
        private readonly ratings: Pick<SnowRatings, 'stations'>,
        private readonly history: Pick<SnowHistory, 'depthsByDay'>,
        private readonly now: () => number = Date.now
    ) {}

    /**
     * Of the station that is nearest to the runs in distance and height, preferably one that measures this season;
     * `undefined` without a suitable one.
     *
     * @throws CatalogNotReadyError before the first import.
     * @throws SkiAreaNotFoundError for unknown IDs.
     */
    execute(id: string): StationSeason | undefined {
        const area = this.index.current().byId.get(id);
        if (!area) throw new SkiAreaNotFoundError(id);
        const { anchor, runElevationM } = area;
        if (runElevationM === undefined) return undefined;
        const now = new Date(this.now());
        const candidates = this.ratings.stations
            .map((station) => {
                const km = distanceKm(anchor, station.location);
                const heightM = Math.abs(station.elevationM - runElevationM);
                return { station, distanceKm: km, heightM, difference: Math.hypot(km / NEARBY_KM, heightM / SIMILAR_HEIGHT_M) };
            })
            .filter((candidate) => candidate.distanceKm <= NEARBY_KM && candidate.heightM <= SIMILAR_HEIGHT_M)
            .sort((a, b) => a.difference - b.difference);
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
}
