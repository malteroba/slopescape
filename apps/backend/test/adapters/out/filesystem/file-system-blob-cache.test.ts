import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';

const text = async (blob: Blob | undefined): Promise<string | undefined> => blob?.text();

async function* chunks(...parts: string[]): AsyncIterable<Uint8Array> {
    for (const part of parts) yield new TextEncoder().encode(part);
}

describe('FileSystemBlobCache', () => {
    let dir: string;
    let time: number;
    const now = (): number => time;
    let cache: FileSystemBlobCache;

    beforeEach(async () => {
        dir = await mkdtemp(join(tmpdir(), 'slopescape-cache-'));
        time = Date.UTC(2026, 0, 1);
        cache = new FileSystemBlobCache(dir, now);
    });

    afterEach(() => rm(dir, { recursive: true, force: true }));

    it('returns undefined for unknown keys', async () => {
        await expect(cache.get('a/b.bin')).resolves.toBeUndefined();
    });

    it('stores byte arrays and streams under nested keys', async () => {
        await cache.put('a/b.bin', new TextEncoder().encode('bytes'));
        await cache.put('a/c.bin', chunks('str', 'eam'));

        expect(await text(await cache.get('a/b.bin'))).toBe('bytes');
        expect(await text(await cache.get('a/c.bin'))).toBe('stream');
    });

    it('persists entries across instances', async () => {
        await cache.put('tile.tif', new Uint8Array([1, 2, 3]));

        const blob = await new FileSystemBlobCache(dir, now).get('tile.tif');

        expect(blob?.size).toBe(3);
    });

    it('expires entries after their TTL', async () => {
        await cache.put('k', new Uint8Array([1]), { ttlMs: 1000 });
        time += 999;
        await expect(cache.get('k')).resolves.toBeDefined();

        time += 1;
        await expect(cache.get('k')).resolves.toBeUndefined();
    });

    it('drops the TTL when an entry is overwritten without one', async () => {
        await cache.put('k', new Uint8Array([1]), { ttlMs: 1000 });
        await cache.put('k', new Uint8Array([2]));
        time += 5000;

        await expect(cache.get('k')).resolves.toBeDefined();
    });

    it('leaves no partial file when the stream fails', async () => {
        async function* failing(): AsyncIterable<Uint8Array> {
            yield new Uint8Array([1]);
            throw new Error('network down');
        }

        await expect(cache.put('broken.bin', failing())).rejects.toThrow('network down');
        await expect(cache.get('broken.bin')).resolves.toBeUndefined();
        expect(await readdir(dir)).toEqual([]);
    });

    it.each(['../escape', 'a//b', '/abs', 'a/./b', 'x.tmp', 'k.meta.json', 'sp ace'])('rejects the invalid key %j', async (key) => {
        await expect(cache.put(key, new Uint8Array([1]))).rejects.toThrow('Invalid cache key');
    });
});
