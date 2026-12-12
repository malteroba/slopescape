import type { BlobCache, BlobGetOptions } from '@/application/ports/blob-cache';

export class FakeBlobCache implements BlobCache {
    readonly entries = new Map<string, Uint8Array<ArrayBuffer>>();
    readonly puts: string[] = [];
    /** Creation time of each entry, by key. */
    readonly createdAt = new Map<string, number>();
    /** Current time in epoch milliseconds; tests advance it to age entries. */
    nowMs = 0;

    async get(key: string, options: BlobGetOptions = {}): Promise<Blob | undefined> {
        const data = this.entries.get(key);
        const age = this.nowMs - (this.createdAt.get(key) ?? 0);
        if (options.maxAgeMs !== undefined && age >= options.maxAgeMs) return undefined;
        return data && new Blob([data]);
    }

    async put(key: string, data: Uint8Array | AsyncIterable<Uint8Array>): Promise<void> {
        this.puts.push(key);
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        if (data instanceof Uint8Array) {
            chunks.push(new Uint8Array(data));
        } else {
            for await (const chunk of data) chunks.push(new Uint8Array(chunk));
        }
        this.entries.set(key, new Uint8Array(await new Blob(chunks).arrayBuffer()));
        this.createdAt.set(key, this.nowMs);
    }
}
