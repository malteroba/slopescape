import type { SnowSeasonRepository } from '@/application/ports/snow-season-repository';
import type { SnowSeason } from '@/domain/ski-areas/snow-reliability';

/** The snow depth of a ski area through the season, which explains its snow reliability. */
export class GetSnowSeasonUseCase {
    constructor(private readonly repository: SnowSeasonRepository) {}

    execute(skiAreaId: string): Promise<SnowSeason | undefined> {
        return this.repository.snowSeason(skiAreaId);
    }
}
