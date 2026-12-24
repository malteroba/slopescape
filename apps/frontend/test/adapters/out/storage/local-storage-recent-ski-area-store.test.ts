import { describe, expect, it } from 'vitest';
import {
    LocalStorageRecentSkiAreaStore,
    RECENT_SKI_AREAS_KEY,
    type RecentStorage,
} from '@/adapters/out/storage/local-storage-recent-ski-area-store';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

const area = (id: string): SkiArea => ({
    id,
    name: id,
    countryCode: 'AT',
    country: 'Austria',
    region: 'Salzburg',
    activities: ['downhill'],
    bbox: { minLon: 13.4, minLat: 47.2, maxLon: 13.6, maxLat: 47.3 },
    isExcerpt: false,
});

const memory = (): RecentStorage & { stored: Map<string, string> } => {
    const stored = new Map<string, string>();
    return { stored, getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => void stored.set(key, value) };
};

describe('LocalStorageRecentSkiAreaStore (FR-SEARCH-011)', () => {
    it('keeps the ski areas most recent first, without duplicates, up to the limit', () => {
        const store = new LocalStorageRecentSkiAreaStore(memory(), 3);

        for (const id of ['a', 'b', 'c', 'a', 'd']) store.add(area(id));

        expect(store.load().map((shown) => shown.id)).toEqual(['d', 'a', 'c']);
        expect(store.load()[0]).toEqual(area('d'));
    });

    it('forgets a ski area', () => {
        const store = new LocalStorageRecentSkiAreaStore(memory());
        store.add(area('a'));
        store.add(area('b'));

        store.remove('a');

        expect(store.load().map((shown) => shown.id)).toEqual(['b']);
    });

    it('skips malformed entries and corrupted storage', () => {
        const storage = memory();
        storage.stored.set(RECENT_SKI_AREAS_KEY, JSON.stringify([{ id: 'x' }, area('a'), 'b']));
        expect(new LocalStorageRecentSkiAreaStore(storage).load()).toEqual([area('a')]);

        storage.stored.set(RECENT_SKI_AREAS_KEY, '{not json');
        expect(new LocalStorageRecentSkiAreaStore(storage).load()).toEqual([]);
    });

    it('works without or with blocked storage', () => {
        const blocked: RecentStorage = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('blocked');
            },
        };
        for (const storage of [undefined, blocked]) {
            const store = new LocalStorageRecentSkiAreaStore(storage);
            store.add(area('a'));
            store.remove('a');
            expect(store.load()).toEqual([]);
        }
    });
});
