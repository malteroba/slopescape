import { describe, expect, it } from 'vitest';
import { BlobCacheSkiAreaCatalog } from '@/adapters/out/blobcache/blob-cache-ski-area-catalog';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { skiArea } from '~/fakes/ski-area-fixtures';

describe('BlobCacheSkiAreaCatalog', () => {
    it('round-trips a snapshot', async () => {
        const catalog = new BlobCacheSkiAreaCatalog(new FakeBlobCache());
        const area = skiArea({
            name: 'Damüls',
            regionName: 'Vorarlberg',
            isExcerpt: true,
            otherPlaces: [{ countryCode: 'DE', countryName: 'Germany' }],
        });
        const withStatistics = skiArea({
            id: 'osm-relation-2',
            name: 'Obertauern',
            runConvention: 'europe',
            statistics: { runLengthKm: { easy: 12.5 }, minElevationM: 1430, maxElevationM: 2050 },
            runElevationM: 1760,
            website: 'https://www.obertauern.com/',
        });
        await catalog.save({ version: 'v1', importedAt: new Date('2026-01-01T00:00:00Z'), areas: [area, withStatistics] });

        const loaded = await catalog.load();

        expect(loaded?.version).toBe('v1');
        expect(loaded?.importedAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
        expect(loaded?.areas).toEqual([area, withStatistics]);
    });

    it('returns undefined when nothing is stored', async () => {
        expect(await new BlobCacheSkiAreaCatalog(new FakeBlobCache()).load()).toBeUndefined();
    });

    it.each([
        ['broken JSON', '{'],
        ['other format version', '{"formatVersion":99}'],
    ])('treats %s as missing', async (_name, content) => {
        const cache = new FakeBlobCache();
        cache.entries.set('skidata/catalog.json', new TextEncoder().encode(content));

        expect(await new BlobCacheSkiAreaCatalog(cache).load()).toBeUndefined();
    });
});
