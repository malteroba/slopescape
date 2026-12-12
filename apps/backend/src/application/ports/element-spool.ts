import type { OsmElement } from '@/domain/osm-element';

/** Temporary storage that groups many OSM elements by bucket without holding them all in memory. */
export interface ElementSpool {
    append(bucket: string, element: OsmElement): Promise<void>;
    /** All elements appended to the bucket so far; empty if none. */
    read(bucket: string): Promise<OsmElement[]>;
    /** Removes all buckets. */
    clear(): Promise<void>;
}
