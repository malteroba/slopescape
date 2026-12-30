import { describe, expect, it } from 'vitest';
import { writeArrayBuffer } from 'geotiff';
import {
    CopernicusElevationSource,
    type FetchFn,
    copernicusTileName,
    copernicusTileUrl,
} from '@/adapters/out/elevation/copernicus-elevation-source';
import { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';

const TILE = new DemTileId(47, 9);
const SIZE = 36; // synthetic tile: 36×36 pixels of 100″ covering N47 E009

const PIXEL_IS_AREA = 1;
const PIXEL_IS_POINT = 2;

/** Elevation = 1000 + 10·col + row by default, so every pixel is identifiable. */
function syntheticTile({
    size = SIZE,
    rasterType = PIXEL_IS_AREA,
    west = 9,
    north = 48,
    elevation = (col: number, row: number): number => 1000 + 10 * col + row,
} = {}): Uint8Array {
    const values = Float32Array.from({ length: size * size }, (_, i) => elevation(i % size, Math.floor(i / size)));
    const buffer = writeArrayBuffer(values, {
        width: size,
        height: size,
        ModelPixelScale: [1 / size, 1 / size, 0],
        ModelTiepoint: [0, 0, 0, west, north, 0],
        GeographicTypeGeoKey: 4326,
        GTModelTypeGeoKey: 2,
        GTRasterTypeGeoKey: rasterType,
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
        const fetch = new FakeFetch(() => new Response(null, { status: 500 }));
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger(), fetch.fn);

        await expect(source.readTileWindow(TILE, window)).rejects.toThrow(ElevationDataUnavailableError);
        await expect(source.readTileWindow(TILE, window)).rejects.toThrow(ElevationDataUnavailableError);
        expect(fetch.urls).toHaveLength(2);
    });

    it('repeats a download after a transient failure, with a timeout (NFR-RESIL-001)', async () => {
        const responses = [new Response(null, { status: 503 }), new Response(tileBytes)];
        const signals: unknown[] = [];
        const fetchFn: FetchFn = async (_, init) => {
            signals.push(init?.signal);
            return responses.shift()!;
        };
        const source = new CopernicusElevationSource(
            'https://dem.test',
            new FakeBlobCache(),
            new FakeLogger(),
            fetchFn,
            async () => undefined
        );

        expect((await source.readTileWindow(TILE, window))?.values[0]).toBe(1183);
        expect(signals).toEqual([expect.any(AbortSignal), expect.any(AbortSignal)]);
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

    it('takes the tie point of a pixel-is-point tile as the centre of its first pixel', async () => {
        const fetch = new FakeFetch(() => new Response(syntheticTile({ rasterType: PIXEL_IS_POINT })));
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger(), fetch.fn);
        // one target sample exactly on the tie point plus 18 columns and 18 rows
        const bbox = BoundingBox.create(9.49, 47.49, 9.51, 47.51);

        const grid = await source.readRegion(bbox, { bbox, width: 1, height: 1 });

        expect(grid.values[0]).toBeCloseTo(1000 + 10 * 18 + 18, 2);
    });

    it('reads the half pixel at the east and south edge of a pixel-is-point tile from the neighbouring tiles', async () => {
        const size = 720; // 5″ pixels: the tiles end 2.5″ before the full degree
        const flat = (west: number, north: number, height: number): Uint8Array =>
            syntheticTile({ size, rasterType: PIXEL_IS_POINT, west, north, elevation: () => height });
        const fetch = new FakeFetch((url) => {
            if (url.includes('N47_00_E009')) return new Response(flat(9, 48, 100));
            if (url.includes('N47_00_E010')) return new Response(flat(10, 48, 200));
            if (url.includes('N46_00_E009')) return new Response(flat(9, 47, 300));
            return new Response(null, { status: 404 });
        });
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger(), fetch.fn);
        const read = async (minLon: number, minLat: number): Promise<number | undefined> => {
            const bbox = BoundingBox.create(minLon, minLat, minLon + 1 / 3600, minLat + 1 / 3600);
            return (await source.readRegion(bbox, { bbox, width: 1, height: 1 })).values[0];
        };

        expect(await read(9.5, 47.5)).toBe(100);
        expect(await read(10 - 1 / 3600, 47.5)).toBe(200);
        expect(await read(9.5, 47)).toBe(300);
    });

    it('describes itself as the GLO-30 source', () => {
        const source = new CopernicusElevationSource('https://dem.test', new FakeBlobCache(), new FakeLogger());

        expect([source.id, source.verticalDatum, source.nativeResolution]).toEqual(['copernicus-glo30', 'EGM2008', { arcSec: 1 }]);
    });
});
