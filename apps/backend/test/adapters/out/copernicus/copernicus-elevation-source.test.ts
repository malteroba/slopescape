import { describe, expect, it } from 'vitest';
import { writeArrayBuffer } from 'geotiff';
import {
    CopernicusElevationSource,
    type FetchFn,
    copernicusTileName,
    copernicusTileUrl,
} from '@/adapters/out/copernicus/copernicus-elevation-source';
import { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';

const TILE = new DemTileId(47, 9);
const SIZE = 36; // synthetic tile: 36×36 pixels of 100″ covering N47 E009

/** Elevation = 1000 + 10·col + row, so every pixel is identifiable. */
function syntheticTile(): Uint8Array {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => 1000 + 10 * (i % SIZE) + Math.floor(i / SIZE));
    const buffer = writeArrayBuffer(values, {
        width: SIZE,
        height: SIZE,
        ModelPixelScale: [1 / SIZE, 1 / SIZE, 0],
        ModelTiepoint: [0, 0, 0, 9, 48, 0],
        GeographicTypeGeoKey: 4326,
        GTModelTypeGeoKey: 2,
        GTRasterTypeGeoKey: 1,
        SampleFormat: [3],
        BitsPerSample: [32],
    });
    return new Uint8Array(buffer);
}

class FakeFetch {
    readonly urls: string[] = [];

    constructor(private readonly respond: (url: string) => Response) {}

    readonly fn: FetchFn = async (input) => {
        this.urls.push(input);
        return this.respond(input);
    };
}

describe('Copernicus tile naming', () => {
    it('formats northern/eastern tiles', () => {
        expect(copernicusTileName(new DemTileId(47, 9))).toBe('Copernicus_DSM_COG_10_N47_00_E009_00_DEM');
    });

    it('formats southern/western tiles', () => {
        expect(copernicusTileName(new DemTileId(-5, -12))).toBe('Copernicus_DSM_COG_10_S05_00_W012_00_DEM');
    });

    it('builds the S3 object URL', () => {
        expect(copernicusTileUrl('https://example.org/', new DemTileId(47, 9))).toBe(
            'https://example.org/Copernicus_DSM_COG_10_N47_00_E009_00_DEM/Copernicus_DSM_COG_10_N47_00_E009_00_DEM.tif'
        );
    });
});

describe('CopernicusElevationSource', () => {
    const tileBytes = syntheticTile();
    const window = BoundingBox.create(9.5, 47.5, 9.6, 47.6); // pixels col 18..21.6, row 14.4..18

    it('downloads the tile into the cache and reads a pixel-aligned window with one pixel padding', async () => {
        const cache = new FakeBlobCache();
        const fetch = new FakeFetch(() => new Response(tileBytes));

        const grid = await new CopernicusElevationSource('https://dem.test', cache, new FakeLogger(), fetch.fn).readTileWindow(
            TILE,
            window
        );

        expect(fetch.urls).toEqual([copernicusTileUrl('https://dem.test', TILE)]);
        expect(cache.puts).toEqual([`copernicus-glo30/${copernicusTileName(TILE)}.tif`]);
        expect(grid?.spec.width).toBe(6); // cols 17..22
        expect(grid?.spec.height).toBe(6); // rows 13..18
        expect(grid?.spec.bbox.minLon).toBeCloseTo(9 + 17 / SIZE, 9);
        expect(grid?.spec.bbox.maxLat).toBeCloseTo(48 - 13 / SIZE, 9);
        expect(grid?.values[0]).toBe(1000 + 10 * 17 + 13);
    });

    it('serves later reads from the cache without network access', async () => {
        const cache = new FakeBlobCache();
        await new CopernicusElevationSource(
            'https://dem.test',
            cache,
            new FakeLogger(),
            new FakeFetch(() => new Response(tileBytes)).fn
        ).readTileWindow(TILE, window);
        const offline = new FakeFetch(() => {
            throw new Error('offline');
        });

        const grid = await new CopernicusElevationSource('https://dem.test', cache, new FakeLogger(), offline.fn).readTileWindow(
            TILE,
            window
        );

        expect(offline.urls).toEqual([]);
        expect(grid?.values[0]).toBe(1183);
    });

    it('downloads a tile only once for concurrent reads', async () => {
        const fetch = new FakeFetch(() => new Response(tileBytes));
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger(), fetch.fn);

        await Promise.all([source.readTileWindow(TILE, window), source.readTileWindow(TILE, window)]);

        expect(fetch.urls).toHaveLength(1);
    });

    it.each([404, 403])('treats HTTP %i as a tile without data and remembers it', async (status) => {
        const cache = new FakeBlobCache();
        const fetch = new FakeFetch(() => new Response(null, { status }));

        await expect(
            new CopernicusElevationSource('https://dem.test', cache, new FakeLogger(), fetch.fn).readTileWindow(TILE, window)
        ).resolves.toBeUndefined();
        await expect(
            new CopernicusElevationSource('https://dem.test', cache, new FakeLogger(), fetch.fn).readTileWindow(TILE, window)
        ).resolves.toBeUndefined();
        expect(fetch.urls).toHaveLength(1);
    });

    it('reports other failures as unavailable elevation data and retries later', async () => {
        const fetch = new FakeFetch(() => new Response(null, { status: 503 }));
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger(), fetch.fn);

        await expect(source.readTileWindow(TILE, window)).rejects.toThrow(ElevationDataUnavailableError);
        await expect(source.readTileWindow(TILE, window)).rejects.toThrow(ElevationDataUnavailableError);
        expect(fetch.urls).toHaveLength(2);
    });

    it('mosaics a region over several tiles into the target grid, tiles without data as 0 m', async () => {
        const fetch = new FakeFetch((url) => (url.includes('E009') ? new Response(tileBytes) : new Response(null, { status: 404 })));
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger(), fetch.fn);
        const bbox = BoundingBox.create(9.95, 47.5, 10.05, 47.6);

        const grid = await source.readRegion(bbox, { bbox, width: 4, height: 2 });

        expect(fetch.urls).toHaveLength(2);
        expect(grid.values[0]).toBeGreaterThan(1300);
        expect(grid.values[3]).toBe(0);
        expect(grid.noDataFill).toBe('zero');
    });

    it('describes itself as the GLO-30 source', () => {
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger());

        expect([source.id, source.verticalDatum, source.nativeResolution]).toEqual(['copernicus-glo30', 'EGM2008', { arcSec: 1 }]);
    });
});
