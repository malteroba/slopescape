import type { MapSearchIndex } from '@/application/services/map-search-index';
import { type MapSearchEntry, searchMap } from '@/domain/map-search/map-search';

/** Enough to list e.g. the restaurants of most ski areas; more would hide the ski areas below them. */
const MAX_RESULTS = 20;

/** Finds runs, lifts, peaks and places in the shown region by name, number or category (FR-SEARCH-021). */
export class SearchMapUseCase {
    constructor(private readonly index: Pick<MapSearchIndex, 'entries'>) {}

    /** The results so far, none without a region; `onMore` is called when there may be more. An empty query only gets the search ready. */
    execute(query: string, onMore?: () => void): MapSearchEntry[] {
        return searchMap(query, this.index.entries(onMore), MAX_RESULTS);
    }
}
