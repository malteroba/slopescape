import type { SnowSeason } from '@/domain/ski-areas/snow-reliability';

/** The snow depth through the season near a ski area, by its ID. */
export interface SnowSeasonRepository {
    /** `undefined` without a suitable measuring station. */
    snowSeason(skiAreaId: string): Promise<SnowSeason | undefined>;
}
