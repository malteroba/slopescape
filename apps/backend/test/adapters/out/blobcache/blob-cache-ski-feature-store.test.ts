import { describe, expect, it } from 'vitest';
import { BlobCacheSkiFeatureStore } from '@/adapters/out/blobcache/blob-cache-ski-feature-store';
import type { SkiAreaFeatures } from '@/domain/ski-feature';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';

const FEATURES: SkiAreaFeatures = {
    lifts: [
        {
            name: 'Uga',
            liftType: 'chair_lift',
            tunnel: true,
            details: { capacity: 2400, occupancy: 6, durationS: 270, heating: true, bubble: false, detachable: true },
            neighbour: 'shown',
            lines: [Int32Array.of(9_870_000, 47_270_000, 9_890_000, 47_290_000)],
        },
    ],
    runs: [
        {
            ref: '3',
            uses: ['downhill'],
            difficulty: 'easy',
            tunnel: true,
            details: { grooming: 'classic', lit: true },
            neighbour: 'cut',
            isArea: true,
            lines: [Int32Array.of(1, 2, 3, 4, 1, 2)],
        },
    ],
};

describe('BlobCacheSkiFeatureStore', () => {
    it('stores one file per ski area and reads it back', async () => {
        const cache = new FakeBlobCache();
        const store = new BlobCacheSkiFeatureStore(cache);

        await store.save('osm-relation-1', FEATURES);

        expect(cache.puts).toEqual(['skidata/features/osm-relation-1.json']);
        expect(await store.load('osm-relation-1')).toEqual(FEATURES);
    });

    it('treats missing and unreadable files as missing', async () => {
        const cache = new FakeBlobCache();
        await cache.put('skidata/features/broken.json', new TextEncoder().encode('{"formatVersion":0}'));
        const store = new BlobCacheSkiFeatureStore(cache);

        expect(await store.load('unknown')).toBeUndefined();
        expect(await store.load('broken')).toBeUndefined();
    });
});
