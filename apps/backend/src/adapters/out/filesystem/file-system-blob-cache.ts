import { randomUUID } from 'node:crypto';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { BlobCache, BlobGetOptions } from '@/application/ports/blob-cache';

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

interface EntryMeta {
    /** Epoch milliseconds of the `put`. */
    createdAt: number;
}

/**
 * Stores blobs as files below `rootDir`. Writes are atomic (temp file + rename); every entry gets a
 * `.meta.json` sidecar with its creation time. Returned blobs are file-backed, so large files are read
 * lazily.
 */
export class FileSystemBlobCache implements BlobCache {
    private readonly rootDir: string;

    constructor(
        rootDir: string,
        private readonly now: () => number = Date.now
    ) {
        this.rootDir = resolve(rootDir);
    }

    async get(key: string, options: BlobGetOptions = {}): Promise<Blob | undefined> {
        const path = this.pathFor(key);
        const modifiedAt = await modifiedAtMs(path);
        if (modifiedAt === undefined) {
            return undefined;
        }
        if (options.maxAgeMs !== undefined) {
            // entries written before `createdAt` was recorded (no sidecar, or one with `expiresAt`) use the file time
            const createdAt = (await readCreatedAt(metaPath(path))) ?? modifiedAt;
            if (this.now() - createdAt >= options.maxAgeMs) {
                return undefined;
            }
        }
        return openAsBlob(path);
    }

    async put(key: string, data: Uint8Array | AsyncIterable<Uint8Array>): Promise<void> {
        const path = this.pathFor(key);
        await mkdir(dirname(path), { recursive: true });
        const tempPath = `${path}.${randomUUID()}.tmp`;
        try {
            await pipeline(data instanceof Uint8Array ? Readable.from([data]) : Readable.from(data), createWriteStream(tempPath));
            const meta: EntryMeta = { createdAt: this.now() };
            await writeFile(metaPath(path), JSON.stringify(meta));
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

/** Modification time of the file in epoch milliseconds, undefined if there is no such file. */
async function modifiedAtMs(path: string): Promise<number | undefined> {
    try {
        const stats = await stat(path);
        return stats.isFile() ? stats.mtimeMs : undefined;
    } catch {
        return undefined;
    }
}

async function readCreatedAt(path: string): Promise<number | undefined> {
    try {
        const meta = JSON.parse(await readFile(path, 'utf8')) as Partial<EntryMeta>;
        return typeof meta.createdAt === 'number' ? meta.createdAt : undefined;
    } catch {
        return undefined;
    }
}
