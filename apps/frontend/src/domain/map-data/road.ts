import type { GeoPoint } from '@/domain/shared/geo';

/**
 * Road classes (OSM `highway`), widest first: the main roads (ramps count as their class) and the minor roads of the
 * `paths` layer (residential, unclassified, service roads); tracks and paths are not roads.
 */
export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/** A main or minor road from OSM (FR-FEAT-014) on the surface; tunnels and galleries are already left out. */
export interface Road {
    id: string;
    roadClass: RoadClass;
    line: readonly GeoPoint[];
}

export interface Roads {
    roads: Road[];
    attribution: string;
}
