import type { SnowStation } from '@/application/ports/snow-history';
import type { SnowReliability, StationWinters } from '@/domain/snow-reliability';

export type RatedStation = SnowStation & StationWinters;

interface Ratings {
    /** By ID of the ski area. */
    readonly reliabilities: ReadonlyMap<string, SnowReliability>;
    /** With enough complete winters. */
    readonly stations: readonly RatedStation[];
}

/** The snow reliability of the ski areas, calculated in advance (ADR-0054) and kept in memory. */
export class SnowRatings {
    private ratings: Ratings | undefined;

    /** False after the start until the first calculation. */
    get isReady(): boolean {
        return this.ratings !== undefined;
    }

    /** `undefined` if it is not known. */
    reliabilityOf(skiAreaId: string): SnowReliability | undefined {
        return this.ratings?.reliabilities.get(skiAreaId);
    }

    get stations(): readonly RatedStation[] {
        return this.ratings?.stations ?? [];
    }

    replace(ratings: Ratings): void {
        this.ratings = ratings;
    }
}
