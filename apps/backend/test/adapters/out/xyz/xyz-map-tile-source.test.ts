import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { type FetchFn, XyzMapTileSource, tileUrl } from '@/adapters/out/xyz/xyz-map-tile-source';
import { BoundingBox } from '@/domain/bounding-box';
import { TextureUnavailableError } from '@/domain/errors';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';

const TILE = { z: 15, x: 17280, y: 11500 };

const png = (r: number, g: number, b: number, size = 256): Promise<Buffer> =>
    sharp({ create: { width: size, height: size, channels: 3, background: { r, g, b } } })
        .png()
        .toBuffer();

interface Setup {
    source: XyzMapTileSource;
    requests: { url: string; init?: RequestInit }[];
    cache: FakeBlobCache;
}

const setup = (respond: () => Promise<Response>, ...emptyTileColors: (readonly [number, number, number])[]): Setup => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const fetchFn: FetchFn = async (url, init) => {
        requests.push({ url, init });
        return respond();
    };
    const cache = new FakeBlobCache();
    const source = new XyzMapTileSource(
        {
            sourceId: 'test',
            urlTemplate: 'https://tiles.example/{z}/{y}/{x}.png',
            attribution: '© test',
            coverage: BoundingBox.create(0, 0, 20, 50),
            maxZoom: 18,
            emptyTileColors,
        },
        cache,
        { userAgent: 'SlopeScape-Test/1.0', fetchFn, log: new FakeLogger(), sleep: async () => undefined }
    );
    return { source, requests, cache };
};

describe('XyzMapTileSource', () => {
    it('fills the URL template', () => {
        expect(tileUrl('https://t/{z}/{y}/{x}.jpeg', TILE)).toBe('https://t/15/11500/17280.jpeg');
    });

    it('fills TMS rows counted from the south', () => {
        expect(tileUrl('https://t/{z}/{x}/{-y}.jpeg', TILE)).toBe(`https://t/15/17280/${2 ** 15 - 1 - 11500}.jpeg`);
    });

    it('fills the EPSG:3857 extent of the tile for WMS', () => {
        expect(tileUrl('https://w?BBOX={bbox}', { z: 1, x: 1, y: 0 })).toBe('https://w?BBOX=0.00,0.00,20037508.34,20037508.34');
        expect(tileUrl('https://w?BBOX={bbox}', { z: 0, x: 0, y: 0 })).toBe(
            'https://w?BBOX=-20037508.34,-20037508.34,20037508.34,20037508.34'
        );
    });

    it('downloads, decodes and caches tiles with a User-Agent', async () => {
        const body = await png(10, 20, 30);
        const { source, requests, cache } = setup(async () => new Response(new Uint8Array(body)));

        const image = await source.readTile(TILE);
        await source.readTile(TILE);

        expect(image?.width).toBe(256);
        expect([...image!.data.subarray(0, 4)]).toEqual([10, 20, 30, 255]);
        expect(requests).toHaveLength(1);
        expect(requests[0]!.url).toBe('https://tiles.example/15/11500/17280.png');
        expect(new Headers(requests[0]!.init?.headers).get('User-Agent')).toBe('SlopeScape-Test/1.0');
        expect(cache.puts).toEqual(['map-tiles/test/15/17280/11500']);
    });

    it('prefetches a tile into the cache, from which it is read', async () => {
        const body = await png(10, 20, 30);
        const { source, requests } = setup(async () => new Response(new Uint8Array(body)));

        await source.prefetchTile(TILE);
        expect(await source.readTile(TILE)).toBeDefined();
        expect(requests).toHaveLength(1);
    });

    it('remembers tiles that do not exist upstream', async () => {
        const { source, requests } = setup(async () => new Response(null, { status: 404 }));

        expect(await source.readTile(TILE)).toBeUndefined();
        expect(await source.readTile(TILE)).toBeUndefined();
        expect(requests).toHaveLength(1);
    });

    it('delivers tiles as they are, from the same cache', async () => {
        const { source, requests } = setup(async () => new Response(Uint8Array.of(1, 2, 3)));

        expect(await source.readEncodedTile(TILE)).toEqual({ bytes: Uint8Array.of(1, 2, 3), contentType: 'image/jpeg' });
        await source.readEncodedTile(TILE);
        expect(requests).toHaveLength(1);
    });

    it('has no encoded tile where the provider has none, and reports failures', async () => {
        expect(await setup(async () => new Response(null, { status: 404 })).source.readEncodedTile(TILE)).toBeUndefined();
        await expect(setup(async () => new Response(null, { status: 500 })).source.readEncodedTile(TILE)).rejects.toThrow(
            TextureUnavailableError
        );
    });

    it('treats uniform tiles of the empty colour as missing imagery', async () => {
        const white = await png(255, 255, 255);
        const { source } = setup(async () => new Response(new Uint8Array(white)), [255, 255, 255]);

        expect(await source.readTile(TILE)).toBeUndefined();
    });

    it('makes the empty colour transparent in tiles at the coverage border', async () => {
        const half = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 255, g: 255, b: 255 } } })
            .composite([{ input: await png(0, 128, 0, 128), left: 0, top: 0 }])
            .png()
            .toBuffer();
        const { source } = setup(async () => new Response(new Uint8Array(half)), [255, 255, 255]);

        const image = (await source.readTile(TILE))!;

        expect([...image.data.subarray(0, 4)]).toEqual([0, 128, 0, 255]);
        expect(image.data[(255 * 256 + 255) * 4 + 3]).toBe(0);
    });

    it('clears several empty colours in one tile', async () => {
        // a white corner and black around the imagery
        const bands = await sharp({ create: { width: 256, height: 256, channels: 3, background: { r: 0, g: 0, b: 0 } } })
            .composite([
                { input: await png(255, 255, 255, 64), left: 0, top: 0 },
                { input: await png(0, 128, 0, 128), left: 64, top: 64 },
            ])
            .png()
            .toBuffer();
        const { source } = setup(async () => new Response(new Uint8Array(bands)), [255, 255, 255], [0, 0, 0]);

        const image = (await source.readTile(TILE))!;
        const alphaAt = (x: number, y: number): number => image.data[(y * 256 + x) * 4 + 3]!;

        expect(alphaAt(10, 10)).toBe(0);
        expect(alphaAt(250, 250)).toBe(0);
        expect(alphaAt(128, 128)).toBe(255);
    });

    it.each([
        [undefined, 2],
        [1, 1],
    ])('with maxConcurrentRequests %s sends at most %i requests at the same time', async (maxConcurrentRequests, expected) => {
        const tile = await png(0, 128, 0);
        let running = 0;
        let most = 0;
        const fetchFn: FetchFn = async () => {
            most = Math.max(most, ++running);
            await new Promise((resolve) => setTimeout(resolve, 1));
            running--;
            return new Response(new Uint8Array(tile));
        };
        const source = new XyzMapTileSource(
            {
                sourceId: 'test',
                urlTemplate: 'https://tiles.example/{z}/{x}/{y}.png',
                attribution: '© test',
                coverage: BoundingBox.create(0, 0, 20, 50),
                maxZoom: 18,
                ...(maxConcurrentRequests !== undefined && { maxConcurrentRequests }),
            },
            new FakeBlobCache(),
            { userAgent: 'SlopeScape-Test/1.0', fetchFn, log: new FakeLogger() }
        );

        await Promise.all([0, 1, 2, 3, 4].map((x) => source.readTile({ z: 15, x, y: 0 })));

        expect(most).toBe(expected);
    });

    it('repeats a request after a transient failure, with a timeout and the User-Agent (NFR-RESIL-001)', async () => {
        const body = await png(10, 20, 30);
        const responses = [new Response(null, { status: 503 }), new Response(new Uint8Array(body))];
        const { source, requests } = setup(async () => responses.shift()!);

        expect(await source.readTile(TILE)).toBeDefined();
        expect(requests).toHaveLength(2);
        for (const { init } of requests) {
            expect(init?.signal).toBeInstanceOf(AbortSignal);
            expect(new Headers(init?.headers).get('User-Agent')).toBe('SlopeScape-Test/1.0');
        }
    });

    it('does not request tiles that nobody waits for any more', async () => {
        const { source, requests } = setup(async () => new Response(null, { status: 404 }));

        await expect(source.prefetchTile(TILE, AbortSignal.abort())).rejects.toThrow(TextureUnavailableError);
        expect(requests).toHaveLength(0);
    });

    it('reports upstream failures as TextureUnavailableError without caching them', async () => {
        const { source, cache } = setup(async () => new Response(null, { status: 503 }));

        await expect(source.readTile(TILE)).rejects.toThrow(TextureUnavailableError);
        expect(cache.puts).toHaveLength(0);
    });
});
