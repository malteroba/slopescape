import type { SnowSeasonDto, SnowSeasonResponseDto } from '@slopescape/contracts';
import { type FetchFn, readJson } from '@/adapters/out/http/http-support';
import type { SnowSeasonRepository } from '@/application/ports/snow-season-repository';
import type { SnowSeason, UsualSnowSeason } from '@/domain/ski-areas/snow-reliability';

export class HttpSnowSeasonRepository implements SnowSeasonRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async snowSeason(skiAreaId: string): Promise<SnowSeason | undefined> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas/${encodeURIComponent(skiAreaId)}/snow-season`);
        const { season } = await readJson<SnowSeasonResponseDto>(response, 'Snow season');
        if (!season) return undefined;
        const { usual, currentCm, ...rest } = season;
        return {
            ...rest,
            currentCm: currentCm.map((depth) => depth ?? undefined),
            ...(usual && { usual: toUsual(usual) }),
        };
    }
}

const toUsual = ({ medianCm, lowCm, highCm, ...rest }: NonNullable<SnowSeasonDto['usual']>): UsualSnowSeason => ({
    ...rest,
    depths: medianCm.map((median, day) => ({ medianCm: median, lowCm: lowCm[day]!, highCm: highCm[day]! })),
});
