export interface BlobGetOptions {
    /** Entries created longer ago than this count as missing; omitted = entries never expire. */
    maxAgeMs?: number;
}

/**
 * Key-value store for binary data. Keys are `/`-separated paths of `[A-Za-z0-9._-]` segments. `put`
 * records the creation time; expiry is decided when reading, so a changed lifetime also applies to
 * existing entries.
 */
export interface BlobCache {
    get(key: string, options?: BlobGetOptions): Promise<Blob | undefined>;
    put(key: string, data: Uint8Array | AsyncIterable<Uint8Array>): Promise<void>;
}
