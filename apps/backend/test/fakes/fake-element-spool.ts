import type { ElementSpool } from '@/application/ports/element-spool';
import type { OsmElement } from '@/domain/osm-element';

export class FakeElementSpool implements ElementSpool {
    readonly buckets = new Map<string, OsmElement[]>();

    async append(bucket: string, element: OsmElement): Promise<void> {
        this.buckets.set(bucket, [...(this.buckets.get(bucket) ?? []), element]);
    }

    async read(bucket: string): Promise<OsmElement[]> {
        return this.buckets.get(bucket) ?? [];
    }

    async clear(): Promise<void> {
        this.buckets.clear();
    }
}
