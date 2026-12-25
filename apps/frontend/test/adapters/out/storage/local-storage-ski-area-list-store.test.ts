import { describe, expect, it } from 'vitest';
import {
    LocalStorageSkiAreaListStore,
    SKI_AREA_LIST_KEY,
    type SkiAreaListStorage,
} from '@/adapters/out/storage/local-storage-ski-area-list-store';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';

const DEFAULTS: SkiAreaListQuery = { tab: 'list', filter: NO_FILTER, sort: DEFAULT_SORT };

function memoryStorage(raw?: string): SkiAreaListStorage & { items: Map<string, string> } {
    const items = new Map<string, string>(raw === undefined ? [] : [[SKI_AREA_LIST_KEY, raw]]);
    return {
        items,
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
        removeItem: (key) => void items.delete(key),
    };
}

describe('LocalStorageSkiAreaListStore (FR-SEARCH-018)', () => {
    it('restores tab, filters and sorting', () => {
        const storage = memoryStorage();
        const query: SkiAreaListQuery = {
            tab: 'map',
            filter: {
                text: 'ski & fun',
                countries: ['AT', 'CH'],
                regions: ['AT:Tyrol', 'CH:Valais, upper'],
                ranges: { runs: { min: 50 }, lifts: { max: 20 } },
                slopes: 'easy',
            },
            sort: { key: 'name', descending: false },
        };

        new LocalStorageSkiAreaListStore(storage).save(query);

        expect(new LocalStorageSkiAreaListStore(storage).load()).toEqual(query);
    });

    it('stores nothing once the filters are reset', () => {
        const storage = memoryStorage('country=AT');

        new LocalStorageSkiAreaListStore(storage).save(DEFAULTS);

        expect(storage.items.has(SKI_AREA_LIST_KEY)).toBe(false);
    });

    it.each([undefined, '', '{"tab":"map"}', 'tab=globe&country=xx&lifts=9..3&sort=-size'])('falls back to the defaults for %s', (raw) => {
        expect(new LocalStorageSkiAreaListStore(memoryStorage(raw)).load()).toEqual(DEFAULTS);
    });

    it('works with missing or blocked storage', () => {
        const blocked = (): never => {
            throw new Error('blocked');
        };
        for (const storage of [undefined, { getItem: blocked, setItem: blocked, removeItem: blocked }]) {
            const store = new LocalStorageSkiAreaListStore(storage);
            expect(() => store.save({ ...DEFAULTS, tab: 'map' })).not.toThrow();
            expect(() => store.save(DEFAULTS)).not.toThrow();
            expect(store.load()).toEqual(DEFAULTS);
        }
    });
});
