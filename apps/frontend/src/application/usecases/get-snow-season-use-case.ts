import type { SnowSeasonRepository } from '@/application/ports/snow-season-repository';
import type { SnowSeason } from '@/domain/ski-areas/snow-reliability';

/** The snow depth through the season near a ski area, which explains its snow reliability (FR-SNOW-004). */
export class GetSnowSeasonUseCase {
    constructor(private readonly repository: SnowSeasonRepository) {}

    execute(skiAreaId: string): Promise<SnowSeason | undefined> {
        return this.repository.snowSeason(skiAreaId);
    }
}
