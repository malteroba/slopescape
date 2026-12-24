import type { SkiAreaListDto, SkiAreaListItemDto, SkiAreaSearchResultDto, SkiAreaSummaryDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import type { SkiArea } from '@/domain/ski-area';
import type { SkiAreaOverview } from '@/domain/ski-area-list';

const NOT_READY = 'Ski-area search is not ready yet – the catalog is still being imported.';

export class HttpSkiAreaCatalog implements SkiAreaCatalog {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async search(query: string, limit: number, signal?: AbortSignal): Promise<SkiArea[]> {
        const params = new URLSearchParams({ q: query, limit: String(limit) });
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas?${params.toString()}`, signal && { signal });
        if (response.status === 503) {
            throw new Error(NOT_READY);
        }
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Ski-area search'));
        }
        const result = (await response.json()) as SkiAreaSearchResultDto;
        return result.items.map(toSkiArea);
    }

    async get(id: string): Promise<SkiArea> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas/${encodeURIComponent(id)}`);
        if (response.status === 404) {
            throw new Error(`Ski area "${id}" not found.`);
        }
        if (response.status === 503) {
            throw new Error(NOT_READY);
        }
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Ski area'));
        }
        return toSkiArea((await response.json()) as SkiAreaSummaryDto);
    }

    async list(): Promise<SkiAreaOverview[]> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas/list`);
        if (response.status === 503) {
            throw new Error(NOT_READY);
        }
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Ski-area list'));
        }
        return ((await response.json()) as SkiAreaListDto).items.map(toOverview);
    }
}

const toOverview = (dto: SkiAreaListItemDto): SkiAreaOverview => ({
    ...commonFields(dto),
    location: { lon: dto.location[0], lat: dto.location[1] },
});

const commonFields = (dto: Omit<SkiAreaListItemDto, 'location'>): Omit<SkiAreaOverview, 'location'> => ({
    id: dto.id,
    name: dto.name,
    countryCode: dto.countryCode,
    country: dto.country,
    ...(dto.region && { region: dto.region }),
    ...(dto.locality && { locality: dto.locality }),
    ...(dto.otherPlaces && { otherPlaces: dto.otherPlaces.map((place) => ({ ...place })) }),
    ...(dto.runConvention && { runConvention: dto.runConvention }),
    liftCount: dto.liftCount,
    ...(dto.statistics && {
        statistics: {
            runLengthKm: { ...dto.statistics.runLengthKm },
            ...(dto.statistics.minElevationM !== undefined && { minElevationM: dto.statistics.minElevationM }),
            ...(dto.statistics.maxElevationM !== undefined && { maxElevationM: dto.statistics.maxElevationM }),
        },
    }),
    ...(dto.website && { website: dto.website }),
});

const toSkiArea = (dto: SkiAreaSummaryDto): SkiArea => ({
    ...commonFields(dto),
    activities: [...dto.activities],
    bbox: { ...dto.bbox },
    isExcerpt: dto.isExcerpt,
});
