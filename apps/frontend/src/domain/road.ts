import type { GeoPoint } from './geo';

/** Main road classes (OSM `highway`), widest first; ramps count as their class. */
export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/** A main road from OSM (FR-FEAT-014) on the surface; tunnels and galleries are already left out. */
export interface Road {
    id: string;
    roadClass: RoadClass;
    line: readonly GeoPoint[];
}

export interface Roads {
    roads: Road[];
    attribution: string;
}
