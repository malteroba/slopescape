import type { SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';

/** Keeps tab, filters and sorting of the list of ski areas (FR-SEARCH-016, FR-SEARCH-018). */
export interface SkiAreaListStore {
    load(): SkiAreaListQuery;
    save(query: SkiAreaListQuery): void;
}
