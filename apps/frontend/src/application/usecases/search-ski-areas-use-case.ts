import type { SkiAreaCatalog } from '@/application/ports/ski-area-catalog';
import { MIN_SEARCH_LENGTH, type SkiArea } from '@/domain/ski-areas/ski-area';

/** Ski-area suggestions for a search text (FR-SEARCH-001); too short queries yield no suggestions. */
export class SearchSkiAreasUseCase {
    constructor(
        private readonly catalog: Pick<SkiAreaCatalog, 'search'>,
        private readonly limit = 10
    ) {}

    async execute(query: string, signal?: AbortSignal): Promise<SkiArea[]> {
        const trimmed = query.trim();
        if (trimmed.length < MIN_SEARCH_LENGTH) return [];
        return this.catalog.search(trimmed, this.limit, signal);
    }
}
