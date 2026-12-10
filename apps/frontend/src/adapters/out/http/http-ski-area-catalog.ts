import type { SkiAreaSearchResultDto, SkiAreaSummaryDto } from '@skimap/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiArea } from '@/domain/ski-area';

export class HttpSkiAreaCatalog implements SkiAreaCatalog {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async search(query: string, limit: number, signal?: AbortSignal): Promise<SkiArea[]> {
        const params = new URLSearchParams({ q: query, limit: String(limit) });
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas?${params.toString()}`, signal && { signal });
        if (response.status === 503) {
            throw new Error('Ski-area search is not ready yet – the catalog is still being imported.');
        }
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Ski-area search'));
        }
        const result = (await response.json()) as SkiAreaSearchResultDto;
        return result.items.map(toSkiArea);
    }
}

const toSkiArea = (dto: SkiAreaSummaryDto): SkiArea => ({
    id: dto.id,
    name: dto.name,
    countryCode: dto.countryCode,
    country: dto.country,
    ...(dto.region && { region: dto.region }),
    ...(dto.locality && { locality: dto.locality }),
    activities: [...dto.activities],
    bbox: { ...dto.bbox },
    isExcerpt: dto.isExcerpt,
});
