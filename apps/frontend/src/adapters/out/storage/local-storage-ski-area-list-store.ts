import { readListQuery, writeListQuery } from '@/adapters/out/url/url-ski-area-list-store';
import type { SkiAreaListStore } from '@/application/ports/ski-area-list-store';
import type { SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';

/** `localStorage` key of the last used tab, filters and sorting of the list of ski areas. */
export const SKI_AREA_LIST_KEY = 'slopescape.skiAreaList';

export type SkiAreaListStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Keeps the last used tab, filters and sorting of the list in the browser storage (FR-SEARCH-018), written like in the
 * URL (`tab=map&country=AT`). With the defaults nothing is stored; missing, blocked or invalid storage means the defaults.
 */
export class LocalStorageSkiAreaListStore implements SkiAreaListStore {
    constructor(private readonly storage: SkiAreaListStorage | undefined) {}

    load(): SkiAreaListQuery {
        return readListQuery(new URLSearchParams(this.read()));
    }

    save(query: SkiAreaListQuery): void {
        const params = new URLSearchParams();
        writeListQuery(params, query);
        try {
            if (params.size === 0) this.storage?.removeItem(SKI_AREA_LIST_KEY);
            else this.storage?.setItem(SKI_AREA_LIST_KEY, params.toString());
        } catch {
            // quota exceeded or storage blocked: the filters are just not remembered
        }
    }

    private read(): string {
        try {
            return this.storage?.getItem(SKI_AREA_LIST_KEY) ?? '';
        } catch {
            return '';
        }
    }
}
