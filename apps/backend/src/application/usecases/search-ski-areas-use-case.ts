import type { SkiAreaIndex } from '@/application/services/ski-area-index';
import type { SkiArea } from '@/domain/ski-area';
import { rankSkiAreas } from '@/domain/ski-area-search';

export interface SkiAreaSearchResult {
    readonly items: SkiArea[];
    readonly catalogVersion: string;
}

/** Ranked ski-area suggestions for a search text (FR-SEARCH-001). */
export class SearchSkiAreasUseCase {
    constructor(private readonly index: Pick<SkiAreaIndex, 'current'>) {}

    /** @throws CatalogNotReadyError before the first import. */
    execute(query: string, limit: number): SkiAreaSearchResult {
        const catalog = this.index.current();
        return { items: rankSkiAreas(query, catalog.entries, limit), catalogVersion: catalog.version };
    }
}
