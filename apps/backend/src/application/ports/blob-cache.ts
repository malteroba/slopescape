export interface BlobPutOptions {
    /** Entry expires after this many milliseconds; omitted = never expires. */
    ttlMs?: number;
}

/** Key-value store for binary data. Keys are `/`-separated paths of `[A-Za-z0-9._-]` segments. */
export interface BlobCache {
    get(key: string): Promise<Blob | undefined>;
    put(key: string, data: Uint8Array | AsyncIterable<Uint8Array>, options?: BlobPutOptions): Promise<void>;
}
