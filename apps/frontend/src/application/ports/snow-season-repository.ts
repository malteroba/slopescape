import type { SnowSeason } from '@/domain/ski-areas/snow-reliability';

/** Snow depths of a ski area through the season, by its ID. */
export interface SnowSeasonRepository {
    /** `undefined` if there are no daily snow depths for the ski area. */
    snowSeason(skiAreaId: string): Promise<SnowSeason | undefined>;
}
