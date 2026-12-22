import type { SkiAreaListQuery } from '@/domain/ski-area-list';

/** Keeps the filters and the sorting of the list of ski areas (FR-SEARCH-016). */
export interface SkiAreaListStore {
    load(): SkiAreaListQuery;
    save(query: SkiAreaListQuery): void;
}
