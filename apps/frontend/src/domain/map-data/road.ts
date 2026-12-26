import type { GeoPoint } from '@/domain/shared/geo';

/**
 * Road classes (OSM `highway`), widest first: the main roads (ramps count as their class) and the minor roads of the
 * `paths` layer (residential, unclassified, service roads); tracks and paths are not roads.
 */
export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/** A main or minor road from OSM (FR-FEAT-014). */
export interface Road {
    id: string;
    roadClass: RoadClass;
    /** Runs on the surface below the roof of a gallery (FR-FEAT-022); only set when true. */
    gallery?: true;
    /** Runs on a bridge (FR-FEAT-024); only set when true. */
    bridge?: true;
    line: readonly GeoPoint[];
}

export interface Roads {
    /** On the surface, with galleries and bridges. */
    roads: Road[];
    /** Below the surface: nothing on the ground above them may depend on these. */
    tunnels: Road[];
    attribution: string;
}
