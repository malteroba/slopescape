import type { BoundingBox } from './bounding-box';
import type { OsmElement, OsmSelector } from './osm-element';

/**
 * A map layer built from OpenStreetMap objects in a bounding box, e.g. buildings. New layers only need a new
 * definition; loading, caching and the HTTP endpoint are shared.
 */
export interface MapLayerDefinition<F = unknown> {
    readonly id: string;
    /**
     * Version of the features `toFeatures` returns; raise it whenever they change (new fields, other rules), so that
     * they are built again: it is part of the cache folder (`layers/<id>-v<version>/`).
     */
    readonly version: number;
    /** The OSM elements the layer is built from. */
    readonly selectors: readonly OsmSelector[];
    /** @param bbox the requested box; elements may extend beyond it, layers may clip them. */
    toFeatures(elements: readonly OsmElement[], bbox: BoundingBox): F[];
}
