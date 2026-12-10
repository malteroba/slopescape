import { randomUUID } from 'node:crypto';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { BlobCache, BlobPutOptions } from '@/application/ports/blob-cache';

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

interface EntryMeta {
    expiresAt: number;
}

/**
 * Stores blobs as files below `rootDir`. Writes are atomic (temp file + rename); entries with a TTL
 * get a `.meta.json` sidecar. Returned blobs are file-backed, so large files are read lazily.
 */
export class FileSystemBlobCache implements BlobCache {
    private readonly rootDir: string;

    constructor(
        rootDir: string,
        private readonly now: () => number = Date.now
    ) {
        this.rootDir = resolve(rootDir);
    }

    async get(key: string): Promise<Blob | undefined> {
        const path = this.pathFor(key);
        if (!(await exists(path))) {
            return undefined;
        }
        const meta = await readMeta(metaPath(path));
        if (meta && meta.expiresAt <= this.now()) {
            return undefined;
        }
        return openAsBlob(path);
    }

    async put(key: string, data: Uint8Array | AsyncIterable<Uint8Array>, options: BlobPutOptions = {}): Promise<void> {
        const path = this.pathFor(key);
        await mkdir(dirname(path), { recursive: true });
        const tempPath = `${path}.${randomUUID()}.tmp`;
        try {
            await pipeline(data instanceof Uint8Array ? Readable.from([data]) : Readable.from(data), createWriteStream(tempPath));
            if (options.ttlMs === undefined) {
                await rm(metaPath(path), { force: true });
            } else {
                const meta: EntryMeta = { expiresAt: this.now() + options.ttlMs };
                await writeFile(metaPath(path), JSON.stringify(meta));
            }
            await rename(tempPath, path);
        } catch (error) {
            await rm(tempPath, { force: true });
            throw error;
        }
    }

    private pathFor(key: string): string {
        const segments = key.split('/');
        if (segments.some((s) => !SEGMENT.test(s) || s.endsWith('.tmp') || s.endsWith('.meta.json'))) {
            throw new Error(`Invalid cache key: ${key}`);
        }
        return join(this.rootDir, ...segments);
    }
}

const metaPath = (path: string): string => `${path}.meta.json`;

async function exists(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    } catch {
        return false;
    }
}

async function readMeta(path: string): Promise<EntryMeta | undefined> {
    try {
        return JSON.parse(await readFile(path, 'utf8')) as EntryMeta;
    } catch {
        return undefined;
    }
}
