import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { MapterhornElevationSource, chooseElevationZoom } from '@/adapters/out/mapterhorn/mapterhorn-elevation-source';
import { BoundingBox } from '@/domain/bounding-box';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { type GridSpec, sampleSpacing } from '@/domain/grid-spec';
import { type MapTileId } from '@/domain/map-tile-id';
import { tileBounds } from '@/domain/web-mercator';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';

const SIZE = 512;
/** Tile at the zoom available worldwide, near Obertauern. */
const COARSE: MapTileId = { z: 12, x: 2201, y: 1435 };
/** Its four children at zoom 13. */
const NORTH_WEST: MapTileId = { z: 13, x: 4402, y: 2870 };

/** Test terrain rising by 1/8 m per zoom-13 pixel eastwards, so every zoom and tile border continues the slope. */
const terrainAt = (tile: MapTileId, column: number): number =>
    1000 + ((tile.x * SIZE + column + 0.5) * 2 ** (13 - tile.z) - NORTH_WEST.x * SIZE) / 8;

async function terrarium(tile: MapTileId, offsetM = 0): Promise<Uint8Array<ArrayBuffer>> {
    const pixels = Buffer.alloc(SIZE * SIZE * 3);
    for (let i = 0; i < SIZE * SIZE; i++) {
        const encoded = Math.round((terrainAt(tile, i % SIZE) + offsetM + 32768) * 256);
        pixels.set([encoded >> 16, (encoded >> 8) & 255, encoded & 255], i * 3);
    }
    return new Uint8Array(
        await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } })
            .webp({ lossless: true })
            .toBuffer()
    );
}

type Answer = (tile: MapTileId) => Promise<Response>;

function setup(answer: Answer): {
    source: MapterhornElevationSource;
    requests: string[];
    userAgents: (string | null)[];
    cache: FakeBlobCache;
} {
    const requests: string[] = [];
    const userAgents: (string | null)[] = [];
    const cache = new FakeBlobCache();
    const source = new MapterhornElevationSource(cache, {
        baseUrl: 'https://tiles.test/',
        userAgent: 'SlopeScape-Test/1.0',
        log: new FakeLogger(),
        cacheTtlMs: 1000,
        sleep: () => Promise.resolve(),
        fetchFn: async (url, init) => {
            const [z, x, y] = url.replace('https://tiles.test/', '').replace('.webp', '').split('/').map(Number) as [
                number,
                number,
                number,
            ];
            requests.push(`${z}/${x}/${y}`);
            userAgents.push(new Headers(init?.headers).get('User-Agent'));
            return answer({ z, x, y });
        },
    });
    return { source, requests, userAgents, cache };
}

const found: Answer = async (tile) => new Response(await terrarium(tile));
const notFound = (): Response => new Response(null, { status: 404 });

/** Box over the inner part `from`–`to` (0–1 on both axes) of a tile, with samples of the given spacing. */
function region(tile: MapTileId, from: number, to: number, spacingM: number): GridSpec {
    const { minLon, maxLat, widthDeg, heightDeg } = tileBounds(tile);
    const bbox = BoundingBox.create(minLon + from * widthDeg, maxLat - to * heightDeg, minLon + to * widthDeg, maxLat - from * heightDeg);
    const samples = Math.round(sampleSpacing({ bbox, width: 1, height: 1 }) / spacingM);
    return { bbox, width: samples, height: samples };
}

/** Largest difference between the grid and the test terrain. */
function maxError({ spec, values }: { spec: GridSpec; values: Float32Array }): number {
    const west = tileBounds(NORTH_WEST);
    return values.reduce((max, value, i) => {
        const lon = spec.bbox.minLon + (((i % spec.width) + 0.5) / spec.width) * spec.bbox.widthDeg;
        const expected = 1000 + (((lon - west.minLon) / west.widthDeg) * SIZE) / 8;
        return Math.max(max, Math.abs(value - expected));
    }, 0);
}

describe('chooseElevationZoom', () => {
    it.each([
        [21, 47, 12],
        [10, 47, 13],
        [6, 47, 14],
        [100, 47, 12],
        [0.1, 47, 17],
    ])('reads samples %d m apart at latitude %d from zoom %d', (spacingM, lat, zoom) => {
        expect(chooseElevationZoom(spacingM, lat)).toBe(zoom);
    });
});

describe('MapterhornElevationSource', () => {
    it('decodes and samples the tiles of the zoom matching the grid', async () => {
        const { source, requests, userAgents } = setup(found);
        const target = region(NORTH_WEST, 0.2, 0.8, 10);

        const grid = await source.readRegion(target.bbox, target);

        expect(requests).toEqual(['13/4402/2870']);
        expect(userAgents).toEqual(['SlopeScape-Test/1.0']);
        expect(grid!.spec).toEqual(target);
        expect(maxError(grid!)).toBeLessThan(0.01);
    });

    it('joins neighbouring tiles without a step', async () => {
        const { source, requests } = setup(found);
        const target = region(COARSE, 0.3, 0.7, 10);

        const grid = await source.readRegion(target.bbox, target);

        expect(requests).toHaveLength(4);
        expect(maxError(grid!)).toBeLessThan(0.01);
    });

    it('fills tiles without finer data from the lower zoom', async () => {
        const { source, requests } = setup(async (tile) => (tile.z === 13 && tile.x > NORTH_WEST.x ? notFound() : found(tile)));
        const target = region(COARSE, 0.3, 0.7, 10);

        const grid = await source.readRegion(target.bbox, target);

        expect(requests.filter((id) => id.startsWith('12/'))).toEqual(['12/2201/1435']);
        expect(grid!.spec).toEqual(target);
        expect(maxError(grid!)).toBeLessThan(0.01);
    });

    it('returns a smaller grid where only coarse data exists', async () => {
        const { source } = setup(async (tile) => (tile.z > 12 ? notFound() : found(tile)));
        const target = region(NORTH_WEST, 0.2, 0.8, 5);

        const grid = await source.readRegion(target.bbox, target);

        expect(sampleSpacing(grid!.spec)).toBeCloseTo(13, 0);
        expect(maxError(grid!)).toBeLessThan(0.01);
    });

    it('does not cover regions without any tile', async () => {
        const { source } = setup(async () => notFound());
        const target = region(NORTH_WEST, 0.2, 0.8, 10);

        expect(await source.readRegion(target.bbox, target)).toBeUndefined();
    });

    it('does not request anything for Japan', async () => {
        const { source, requests } = setup(found);
        const bbox = BoundingBox.create(137.8, 36.65, 137.9, 36.75);

        expect(await source.readRegion(bbox, { bbox, width: 64, height: 64 })).toBeUndefined();
        expect(requests).toHaveLength(0);
    });

    it('caches tiles and missing tiles until they expire', async () => {
        const { source, requests, cache } = setup(async (tile) => (tile.z > 12 ? notFound() : found(tile)));
        const target = region(NORTH_WEST, 0.2, 0.8, 10);

        await source.readRegion(target.bbox, target);
        await source.readRegion(target.bbox, target);
        expect(requests).toEqual(['13/4402/2870', '12/2201/1435']);
        expect(cache.puts).toEqual(['mapterhorn/13/4402/2870.webp', 'mapterhorn/12/2201/1435.webp']);

        cache.nowMs = 1000;
        await source.readRegion(target.bbox, target);
        expect(requests).toHaveLength(4);
    });

    it('retries a transient failure', async () => {
        let failures = 1;
        const { source, requests } = setup(async (tile) => (failures-- > 0 ? new Response(null, { status: 503 }) : found(tile)));
        const target = region(NORTH_WEST, 0.2, 0.8, 10);

        expect(await source.readRegion(target.bbox, target)).toBeDefined();
        expect(requests).toHaveLength(2);
    });

    it.each<[string, Answer]>([
        ['the server fails', async () => new Response(null, { status: 503 })],
        ['the server refuses', async () => new Response(null, { status: 403 })],
        ['the network fails', () => Promise.reject(new Error('offline'))],
        ['a tile is no image', async () => new Response('oops')],
    ])('reports the data as unavailable if %s', async (_, answer) => {
        const { source } = setup(answer);
        const target = region(NORTH_WEST, 0.2, 0.8, 10);

        await expect(source.readRegion(target.bbox, target)).rejects.toThrow(ElevationDataUnavailableError);
    });
});
