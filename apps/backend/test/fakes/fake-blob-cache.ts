import type { BlobCache } from '@/application/ports/blob-cache';

export class FakeBlobCache implements BlobCache {
    readonly entries = new Map<string, Uint8Array<ArrayBuffer>>();
    readonly puts: string[] = [];

    async get(key: string): Promise<Blob | undefined> {
        const data = this.entries.get(key);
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
    }
}
