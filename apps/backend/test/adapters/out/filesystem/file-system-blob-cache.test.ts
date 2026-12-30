import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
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

    it('deletes the old files of one folder only (NFR-CACHE-004)', async () => {
        const old = new Date(time - 1001);
        const recent = new Date(time - 999);
        const files = { 'map-tiles/a/1/2': old, 'map-tiles/a/1/3': recent, 'osm/x.json': old };
        for (const [key, writtenAt] of Object.entries(files)) {
            await cache.put(key, new Uint8Array(10));
            const path = join(dir, key.endsWith('.json') ? `${key}.zst` : key);
            await utimes(path, writtenAt, writtenAt);
            await utimes(join(dir, `${key}.meta.json`), writtenAt, writtenAt);
        }

        const deleted = await cache.deleteOlderThan('map-tiles', 1000);

        expect(deleted.files).toBe(2);
        expect(await readdir(join(dir, 'map-tiles/a/1'))).toEqual(['3', '3.meta.json']);
        expect(await cache.get('osm/x.json')).toBeDefined();
        await expect(cache.deleteOlderThan('missing', 0)).resolves.toEqual({ files: 0, bytes: 0 });
        await expect(cache.deleteOlderThan('..', 0)).rejects.toThrow('Invalid cache key');
    });

    it('persists entries across instances', async () => {
        await cache.put('tile.tif', new Uint8Array([1, 2, 3]));

        const blob = await new FileSystemBlobCache(dir, now).get('tile.tif');

        expect(blob?.size).toBe(3);
    });

    it('treats entries older than the requested max age as missing', async () => {
        await cache.put('k', new Uint8Array([1]));
        time += 999;
        await expect(cache.get('k', { maxAgeMs: 1000 })).resolves.toBeDefined();

        time += 1;
        await expect(cache.get('k', { maxAgeMs: 1000 })).resolves.toBeUndefined();
        await expect(cache.get('k', { maxAgeMs: 2000 })).resolves.toBeDefined();
        await expect(cache.get('k')).resolves.toBeDefined();
    });

    it('stores the creation time, so a changed max age applies to existing entries', async () => {
        await cache.put('k', new Uint8Array([1]));

        expect(JSON.parse(await readFile(join(dir, 'k.meta.json'), 'utf8'))).toEqual({ createdAt: time });
    });

    it('restarts the age when an entry is overwritten', async () => {
        await cache.put('k', new Uint8Array([1]));
        time += 5000;
        await cache.put('k', new Uint8Array([2]));

        await expect(cache.get('k', { maxAgeMs: 1000 })).resolves.toBeDefined();
    });

    it('ages entries without a creation time (older format) by their file time', async () => {
        await cache.put('k', new Uint8Array([1]));
        await writeFile(join(dir, 'k.meta.json'), JSON.stringify({ expiresAt: 0 }));
        const old = new Date(time - 10_000);
        await utimes(join(dir, 'k'), old, old);

        await expect(cache.get('k', { maxAgeMs: 20_000 })).resolves.toBeDefined();
        await expect(cache.get('k', { maxAgeMs: 10_000 })).resolves.toBeUndefined();
    });

    it('stores JSON compressed and other formats as they are (ADR-0036)', async () => {
        const json = JSON.stringify(Array.from({ length: 500 }, () => 'the same'));
        await cache.put('a.json', new TextEncoder().encode(json));
        await cache.put('b.json', chunks(json.slice(0, 100), json.slice(100)));
        await cache.put('c.png', chunks(json));

        expect((await readdir(dir)).filter((name) => !name.endsWith('.meta.json')).sort()).toEqual(['a.json.zst', 'b.json.zst', 'c.png']);
        expect((await readFile(join(dir, 'a.json.zst'))).length).toBeLessThan(json.length / 10);
        expect(await text(await cache.get('a.json'))).toBe(json);
        expect(await text(await cache.get('b.json'))).toBe(json);
        expect((await cache.get('a.json'))?.size).toBe(json.length);
    });

    it('ages compressed entries', async () => {
        await cache.put('a.json', new TextEncoder().encode('1'));
        time += 1000;

        await expect(cache.get('a.json', { maxAgeMs: 1001 })).resolves.toBeDefined();
        await expect(cache.get('a.json', { maxAgeMs: 1000 })).resolves.toBeUndefined();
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

    it.each(['../escape', '..', 'a/../../escape', '..\\escape', 'a\0', 'a//b', '/abs', 'a/./b', 'x.tmp', 'k.meta.json', 'k.zst', 'sp ace'])(
        'rejects the invalid key %j',
        async (key) => {
            await expect(cache.put(key, new Uint8Array([1]))).rejects.toThrow('Invalid cache key');
            await expect(cache.get(key)).rejects.toThrow('Invalid cache key');
        }
    );
});
