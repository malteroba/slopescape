import { randomUUID } from 'node:crypto';
import { createWriteStream, openAsBlob } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { createZstdCompress, zstdDecompress } from 'node:zlib';
import type { BlobCache, BlobGetOptions } from '@/application/ports/blob-cache';
import type { CacheCleaner } from '@/application/ports/cache-cleaner';

const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const RESERVED_SUFFIXES = ['.tmp', '.meta.json', '.zst'];
const decompress = promisify(zstdDecompress);

interface EntryMeta {
    /** Epoch milliseconds of the `put`. */
    createdAt: number;
}

/** Entries in formats that are not compressed themselves are stored compressed (ADR-0036). */
const isCompressedEntry = (key: string): boolean => /\.(json|f32)$/.test(key);

/**
 * Stores blobs as files below `rootDir`. Writes are atomic (temp file + rename); every entry gets a
 * `.meta.json` sidecar with its creation time. JSON entries and terrain grids are compressed (ADR-0036); all other
 * blobs are returned file-backed, so large files are read lazily.
 */
export class FileSystemBlobCache implements BlobCache, CacheCleaner {
    private readonly rootDir: string;

    constructor(
        rootDir: string,
        private readonly now: () => number = Date.now
    ) {
        this.rootDir = resolve(rootDir);
    }

    async get(key: string, options: BlobGetOptions = {}): Promise<Blob | undefined> {
        const path = this.pathFor(key);
        const isCompressed = isCompressedEntry(key);
        const file = isCompressed ? compressedPath(path) : path;
        const modifiedAt = await modifiedAtMs(file);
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
        return isCompressed ? new Blob([new Uint8Array(await decompress(await readFile(file)))]) : openAsBlob(file);
    }

    async put(key: string, data: Uint8Array | AsyncIterable<Uint8Array>): Promise<void> {
        const path = this.pathFor(key);
        const isCompressed = isCompressedEntry(key);
        await mkdir(dirname(path), { recursive: true });
        const tempPath = `${path}.${randomUUID()}.tmp`;
        try {
            const source = data instanceof Uint8Array ? Readable.from([data]) : Readable.from(data);
            const target = createWriteStream(tempPath);
            await (isCompressed ? pipeline(source, createZstdCompress(), target) : pipeline(source, target));
            const meta: EntryMeta = { createdAt: this.now() };
            await writeFile(metaPath(path), JSON.stringify(meta));
            await rename(tempPath, isCompressed ? compressedPath(path) : path);
        } catch (error) {
            await rm(tempPath, { force: true });
            throw error;
        }
    }

    /** By the modification time, as reading the sidecar of every tile would take long; includes sidecars and abandoned temp files. */
    async deleteOlderThan(folder: string, ageMs: number): Promise<{ files: number; bytes: number }> {
        const deleted = { files: 0, bytes: 0 };
        const before = this.now() - ageMs;
        for await (const path of filesBelow(this.pathFor(folder))) {
            // a temp file may be renamed meanwhile
            const stats = await stat(path).catch(() => undefined);
            if (!stats || stats.mtimeMs >= before) continue;
            await rm(path, { force: true });
            deleted.files++;
            deleted.bytes += stats.size;
        }
        return deleted;
    }

    private pathFor(key: string): string {
        const segments = key.split('/');
        if (segments.some((s) => !SEGMENT.test(s) || RESERVED_SUFFIXES.some((suffix) => s.endsWith(suffix)))) {
            throw new Error(`Invalid cache key: ${key}`);
        }
        // second barrier behind the segment check, in the form static analysis (CodeQL) recognises
        const path = resolve(this.rootDir, ...segments);
        if (!path.startsWith(this.rootDir + sep)) {
            throw new Error(`Invalid cache key: ${key}`);
        }
        return path;
    }
}

const metaPath = (path: string): string => `${path}.meta.json`;
const compressedPath = (path: string): string => `${path}.zst`;

/** Regular files in all levels below a folder; none if it does not exist. */
async function* filesBelow(dir: string): AsyncGenerator<string> {
    const entries = await readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
    });
    for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) yield* filesBelow(path);
        else if (entry.isFile()) yield path;
    }
}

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
