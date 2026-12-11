import { describe, expect, it } from 'vitest';
import { LocalStorageViewStore, VIEW_KEY, type ViewStorage } from '@/adapters/out/storage/local-storage-view-store';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const view = { cameraPosition: { x: 1.5, y: 2000.25, z: -3 }, target: { x: 0, y: 1500, z: 12.75 } };

function memoryStorage(): ViewStorage & { items: Map<string, string> } {
    const items = new Map<string, string>();
    return {
        items,
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
    };
}

describe('LocalStorageViewStore (FR-CAM-007)', () => {
    it('restores the saved view for the same region', () => {
        const storage = memoryStorage();
        new LocalStorageViewStore(storage).save(bbox, view);

        expect(new LocalStorageViewStore(storage).load({ ...bbox })).toEqual(view);
    });

    it('has nothing for another region', () => {
        const store = new LocalStorageViewStore(memoryStorage());
        store.save(bbox, view);

        expect(store.load({ ...bbox, maxLat: 47.4 })).toBeUndefined();
    });

    it.each(['not json', '{}', JSON.stringify({ bbox, view: { cameraPosition: { x: 1 }, target: view.target } })])(
        'ignores corrupted data %s',
        (raw) => {
            const storage = memoryStorage();
            storage.items.set(VIEW_KEY, raw);

            expect(new LocalStorageViewStore(storage).load(bbox)).toBeUndefined();
        }
    );

    it('copes with missing or failing storage', () => {
        const failing: ViewStorage = {
            getItem: () => {
                throw new Error('blocked');
            },
            setItem: () => {
                throw new Error('quota');
            },
        };

        for (const store of [new LocalStorageViewStore(undefined), new LocalStorageViewStore(failing)]) {
            expect(() => store.save(bbox, view)).not.toThrow();
            expect(store.load(bbox)).toBeUndefined();
        }
    });
});
