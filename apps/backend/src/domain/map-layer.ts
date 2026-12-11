import type { OsmElement, OsmSelector } from './osm-element';

/**
 * A map layer built from OpenStreetMap objects in a bounding box, e.g. buildings. New layers only need a new
 * definition; loading, caching and the HTTP endpoint are shared.
 */
export interface MapLayerDefinition<F = unknown> {
    readonly id: string;
    /** The OSM elements the layer is built from. */
    readonly selectors: readonly OsmSelector[];
    toFeatures(elements: readonly OsmElement[]): F[];
}
