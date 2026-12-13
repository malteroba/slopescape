import { describe, expect, it } from 'vitest';
import { writeArrayBuffer } from 'geotiff';
import { CogRangeSource } from '@/adapters/out/cog/cog-range-source';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeRangeServer } from '~/fakes/fake-range-server';

const URL = 'https://cog.test/a.tif';
const SIZE = 64;

function tiff(): Uint8Array {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => i);
    return new Uint8Array(
        writeArrayBuffer(values, { width: SIZE, height: SIZE, SampleFormat: [3], BitsPerSample: [32], ModelPixelScale: [1, 1, 0] })
    );
}

function setup(): { server: FakeRangeServer; cache: FakeBlobCache; source: () => CogRangeSource } {
    const server = new FakeRangeServer();
    server.files.set(URL, tiff());
    const cache = new FakeBlobCache();
    const source = (): CogRangeSource =>
        new CogRangeSource(cache, {
            userAgent: 'SlopeScape/test',
            log: new FakeLogger(),
            logName: 'test',
            fetchFn: server.fn,
            blockSize: 4096,
        });
    return { server, cache, source };
}

describe('CogRangeSource', () => {
    it('reads a GeoTIFF with range requests of aligned blocks, sending the User-Agent', async () => {
        const { server, source } = setup();

        const image = await (await source().open(URL, 'test/a'))!.getImage();
        const window = await image.readRasters({ window: [10, 20, 12, 21], interleave: true });

        expect(Array.from(window as ArrayLike<number>)).toEqual([20 * SIZE + 10, 20 * SIZE + 11]);
        expect(server.requests.every((r) => /^bytes=\d+-\d+$/.test(r.range ?? '') && r.userAgent === 'SlopeScape/test')).toBe(true);
        expect(server.requests.map((r) => Number(r.range!.slice(6).split('-')[0]) % 4096)).toEqual(server.requests.map(() => 0));
    });

    it('serves blocks from the cache later, without network access', async () => {
        const { server, source } = setup();
        const first = await (await source().open(URL, 'test/a'))!.getImage();
        await first.readRasters({ window: [0, 0, 4, 4] });
        const requests = server.requests.length;

        const again = await (await source().open(URL, 'test/a'))!.getImage();
        const window = await again.readRasters({ window: [0, 0, 4, 4], interleave: true });

        expect(server.requests).toHaveLength(requests);
        expect((window as ArrayLike<number>)[5]).toBe(SIZE + 1);
    });

    it('remembers files that do not exist', async () => {
        const { server, cache, source } = setup();

        await expect(source().open('https://cog.test/missing.tif', 'test/missing')).resolves.toBeUndefined();
        await expect(source().open('https://cog.test/missing.tif', 'test/missing')).resolves.toBeUndefined();

        expect(server.requests).toHaveLength(1);
        expect(cache.puts).toEqual(['test/missing/missing']);
    });

    it.each([200, 503])('refuses HTTP %i instead of a partial response and retries later', async (status) => {
        const { server, source } = setup();
        server.status = status;
        const cog = source();

        await expect(cog.open(URL, 'test/a')).rejects.toThrow(`HTTP ${status}`);
        server.status = undefined;
        await expect(cog.open(URL, 'test/a')).resolves.toBeDefined();
    });
});
