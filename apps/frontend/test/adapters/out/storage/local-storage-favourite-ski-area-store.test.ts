import { describe, expect, it } from 'vitest';
import {
    FAVOURITE_SKI_AREAS_KEY,
    type FavouriteStorage,
    LocalStorageFavouriteSkiAreaStore,
} from '@/adapters/out/storage/local-storage-favourite-ski-area-store';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';

const area: FavouriteSkiArea = {
    id: 'a',
    name: 'Zermatt',
    countryCode: 'CH',
    country: 'Switzerland',
    region: 'Valais',
    otherPlaces: [{ countryCode: 'IT', country: 'Italy' }],
};

const memory = (): FavouriteStorage & { stored: Map<string, string> } => {
    const stored = new Map<string, string>();
    return { stored, getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => void stored.set(key, value) };
};

describe('LocalStorageFavouriteSkiAreaStore (FR-FAV-001)', () => {
    it('keeps the favourites', () => {
        const storage = memory();
        new LocalStorageFavouriteSkiAreaStore(storage).save([area]);
        expect(new LocalStorageFavouriteSkiAreaStore(storage).load()).toEqual([area]);
    });

    it('skips malformed entries and corrupted storage', () => {
        const storage = memory();
        const store = new LocalStorageFavouriteSkiAreaStore(storage);
        storage.stored.set(FAVOURITE_SKI_AREAS_KEY, JSON.stringify([{ id: 'x' }, null, area, { ...area, otherPlaces: [1] }]));
        expect(store.load()).toEqual([area]);
        storage.stored.set(FAVOURITE_SKI_AREAS_KEY, '{');
        expect(store.load()).toEqual([]);
    });

    it('works without or with blocked storage', () => {
        const blocked = (): never => {
            throw new Error('blocked');
        };
        for (const storage of [undefined, { getItem: blocked, setItem: blocked }]) {
            const store = new LocalStorageFavouriteSkiAreaStore(storage);
            store.save([area]);
            expect(store.load()).toEqual([]);
        }
    });

    it('reports changes by other tabs, not those of other keys', () => {
        const events = new EventTarget();
        const store = new LocalStorageFavouriteSkiAreaStore(memory(), events as unknown as Window);
        let changes = 0;
        store.onChange(() => changes++);
        for (const key of [FAVOURITE_SKI_AREAS_KEY, 'other', null]) events.dispatchEvent(Object.assign(new Event('storage'), { key }));
        expect(changes).toBe(2);
    });
});
