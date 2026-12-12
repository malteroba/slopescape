import type { BlobCache } from '@/application/ports/blob-cache';
import type { OsmElement, OsmSelector } from '@/domain/osm-element';
import { type MapTileId, mapTileKey } from '@/domain/web-mercator';

/** Web Mercator zoom of the OSM query grid: tiles of ~6.7 km × 6.7 km in the Alps (ADR-0019). */
export const OSM_QUERY_ZOOM = 12;

/**
 * OSM elements per selector set and z12 tile, as `osm/<selectors hash>/<z>/<x>/<y>.json`. Shared by map
 * layers (filled from Overpass) and the extract import (ADR-0020), so both write the same keys.
 */
export class OsmTileCache {
    constructor(private readonly cache: BlobCache) {}

    /** Selectors without duplicates in their first order, as queried and hashed. */
    static normalize(selectors: readonly OsmSelector[]): OsmSelector[] {
        const byKey = new Map(selectors.map((s) => [JSON.stringify([s.types, s.key, s.value]), s]));
        return [...byKey.values()];
    }

    /** Changes when the selectors change, so cached elements of other selectors are not reused. */
    static selectorsHash(selectors: readonly OsmSelector[]): string {
        return fnv1a(JSON.stringify(OsmTileCache.normalize(selectors)));
    }

    static key(selectors: readonly OsmSelector[], tile: MapTileId): string {
        return `osm/${OsmTileCache.selectorsHash(selectors)}/${mapTileKey(tile)}.json`;
    }

    /** Cached elements of the tile, undefined if missing or older than `maxAgeMs`. */
    async read(selectors: readonly OsmSelector[], tile: MapTileId, maxAgeMs: number): Promise<OsmElement[] | undefined> {
        const blob = await this.cache.get(OsmTileCache.key(selectors, tile), { maxAgeMs });
        return blob && (JSON.parse(await blob.text()) as OsmElement[]);
    }

    write(selectors: readonly OsmSelector[], tile: MapTileId, elements: readonly OsmElement[]): Promise<void> {
        return this.cache.put(OsmTileCache.key(selectors, tile), new TextEncoder().encode(JSON.stringify(elements)));
    }
}

/** 32-bit FNV-1a hash as hex; enough to tell query versions apart. */
function fnv1a(text: string): string {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}
