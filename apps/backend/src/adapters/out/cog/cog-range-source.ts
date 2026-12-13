import { GeoTIFF } from 'geotiff';
import type { BlobCache } from '@/application/ports/blob-cache';
import type { Logger } from '@/application/ports/logger';
import { loggingFetch } from '../http/logging-fetch';
import type { FetchFn } from '../http/retrying-fetch';

export interface CogRangeSourceOptions {
    userAgent: string;
    log: Logger;
    /** Name in the request log, e.g. `bev-als-dtm`. */
    logName: string;
    fetchFn?: FetchFn;
    /** Size of the cached, aligned byte blocks; default 1 MiB. */
    blockSize?: number;
}

type GeoTiffSource = Parameters<typeof GeoTIFF.fromSource>[0];

const DEFAULT_BLOCK_SIZE = 1024 * 1024;
const MISSING = 'missing';

class MissingFileError extends Error {}

/**
 * Opens Cloud Optimized GeoTIFFs too large to download whole (ADR-0022): geotiff reads arbitrary byte ranges,
 * which are served from aligned blocks cached in the `BlobCache` (`<key>/<block index>`) and fetched with HTTP
 * range requests otherwise, one request at a time. Files that do not exist (HTTP 404) are remembered
 * (`<key>/missing`). The cache never expires: callers put the dataset version into the key.
 */
export class CogRangeSource {
    private readonly fetchFn: FetchFn;
    private readonly blockSize: number;
    private readonly tiffs = new Map<string, Promise<GeoTIFF | undefined>>();
    private readonly blocks = new Map<string, Promise<ArrayBuffer>>();
    private queue: Promise<unknown> = Promise.resolve();

    constructor(
        private readonly cache: BlobCache,
        private readonly options: CogRangeSourceOptions
    ) {
        const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
        this.fetchFn = loggingFetch(fetchFn, options.log, options.logName);
        this.blockSize = options.blockSize ?? DEFAULT_BLOCK_SIZE;
    }

    /** The GeoTIFF at `url`, or `undefined` if it does not exist; `key` is the cache prefix of its blocks. */
    open(url: string, key: string): Promise<GeoTIFF | undefined> {
        let pending = this.tiffs.get(key);
        if (!pending) {
            pending = this.openFile(url, key);
            pending.catch(() => this.tiffs.delete(key));
            this.tiffs.set(key, pending);
        }
        return pending;
    }

    private async openFile(url: string, key: string): Promise<GeoTIFF | undefined> {
        if (await this.cache.get(`${key}/${MISSING}`)) return undefined;
        try {
            await this.block(url, key, 0);
        } catch (error) {
            if (!(error instanceof MissingFileError)) throw error;
            await this.cache.put(`${key}/${MISSING}`, new Uint8Array(0));
            return undefined;
        }
        const source = {
            fileSize: null,
            fetch: (slices: readonly { offset: number; length: number }[]): Promise<ArrayBuffer[]> =>
                Promise.all(slices.map((slice) => this.read(url, key, slice.offset, slice.length))),
            close: async (): Promise<void> => undefined,
        };
        return GeoTIFF.fromSource(source as unknown as GeoTiffSource);
    }

    /** Bytes `offset … offset + length` (shorter at the end of the file), assembled from blocks. */
    private async read(url: string, key: string, offset: number, length: number): Promise<ArrayBuffer> {
        const first = Math.floor(offset / this.blockSize);
        const last = Math.floor((offset + length - 1) / this.blockSize);
        const parts = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => this.block(url, key, first + i)));
        const result = new Uint8Array(length);
        let filled = 0;
        parts.forEach((part, i) => {
            const blockStart = (first + i) * this.blockSize;
            const from = Math.max(offset - blockStart, 0);
            const to = Math.min(offset + length - blockStart, part.byteLength);
            if (to <= from) return;
            result.set(new Uint8Array(part, from, to - from), blockStart + from - offset);
            filled = blockStart + to - offset;
        });
        return result.buffer.slice(0, filled);
    }

    private block(url: string, key: string, index: number): Promise<ArrayBuffer> {
        const blockKey = `${key}/${index}`;
        let pending = this.blocks.get(blockKey);
        if (!pending) {
            pending = this.loadBlock(url, blockKey, index);
            // keep only the in-flight loads; finished blocks are read from the cache again
            void pending.then(
                () => this.blocks.delete(blockKey),
                () => this.blocks.delete(blockKey)
            );
            this.blocks.set(blockKey, pending);
        }
        return pending;
    }

    private async loadBlock(url: string, blockKey: string, index: number): Promise<ArrayBuffer> {
        const cached = await this.cache.get(blockKey);
        if (cached) return cached.arrayBuffer();
        const data = await this.enqueue(() => this.fetchBlock(url, index));
        await this.cache.put(blockKey, new Uint8Array(data));
        return data;
    }

    private async fetchBlock(url: string, index: number): Promise<ArrayBuffer> {
        const start = index * this.blockSize;
        const response = await this.fetchFn(url, {
            headers: { 'User-Agent': this.options.userAgent, 'Range': `bytes=${start}-${start + this.blockSize - 1}` },
        });
        if (response.status === 404) throw new MissingFileError(`${url} does not exist`);
        if (response.status === 416) return new ArrayBuffer(0);
        if (response.status !== 206) {
            // never download a whole multi-GB file because a server ignores the range
            await response.body?.cancel();
            throw new Error(`HTTP ${response.status} for a range request to ${url}`);
        }
        return response.arrayBuffer();
    }

    private enqueue<T>(task: () => Promise<T>): Promise<T> {
        const run = this.queue.then(task, task);
        this.queue = run.catch(() => undefined);
        return run;
    }
}
