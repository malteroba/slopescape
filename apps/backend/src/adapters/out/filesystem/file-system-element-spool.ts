import { appendFile, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { ElementSpool } from '@/application/ports/element-spool';
import type { OsmElement } from '@/domain/osm-element';

const DEFAULT_FLUSH_BYTES = 64 * 1024 * 1024;

/**
 * Buckets as NDJSON files below `dir`. Appends are buffered in memory and written in batches, so millions
 * of elements need neither millions of writes nor all elements in memory.
 */
export class FileSystemElementSpool implements ElementSpool {
    private buffers = new Map<string, string[]>();
    private bufferedBytes = 0;

    constructor(
        private readonly dir: string,
        private readonly flushBytes = DEFAULT_FLUSH_BYTES
    ) {}

    async append(bucket: string, element: OsmElement): Promise<void> {
        const line = `${JSON.stringify(element)}\n`;
        const lines = this.buffers.get(bucket);
        if (lines) lines.push(line);
        else this.buffers.set(bucket, [line]);
        this.bufferedBytes += line.length;
        if (this.bufferedBytes >= this.flushBytes) await this.flush();
    }

    async read(bucket: string): Promise<OsmElement[]> {
        await this.flush();
        let text: string;
        try {
            text = await readFile(this.pathFor(bucket), 'utf8');
        } catch {
            return [];
        }
        return text
            .split('\n')
            .filter((line) => line.length > 0)
            .map((line) => JSON.parse(line) as OsmElement);
    }

    async clear(): Promise<void> {
        this.buffers.clear();
        this.bufferedBytes = 0;
        await rm(this.dir, { recursive: true, force: true });
    }

    private async flush(): Promise<void> {
        if (this.buffers.size === 0) return;
        const buffers = this.buffers;
        this.buffers = new Map();
        this.bufferedBytes = 0;
        await mkdir(this.dir, { recursive: true });
        for (const [bucket, lines] of buffers) await appendFile(this.pathFor(bucket), lines.join(''));
    }

    private pathFor(bucket: string): string {
        return join(this.dir, `${bucket.replaceAll('/', '_')}.ndjson`);
    }
}
