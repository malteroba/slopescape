import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmTags, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';

/** Main road classes (OSM `highway`), widest first; `*_link` ramps count as their class. */
export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/** A main road from OSM (FR-FEAT-014), mapped as a line; tunnels and galleries are left out. */
export interface Road {
    id: string;
    roadClass: RoadClass;
    /** Clipped to the box; a road leaving and re-entering it yields one road per piece. */
    line: LonLat[];
}

/** Main roads in the box (ways only), without tunnels and covered galleries, which do not run on the surface. */
export const ROADS_LAYER: MapLayerDefinition<Road> = {
    id: 'roads',
    version: 1,
    selectors: ROAD_CLASSES.flatMap((roadClass) => [
        { types: ['way'] as const, key: 'highway', value: roadClass },
        { types: ['way'] as const, key: 'highway', value: `${roadClass}_link` },
    ]),
    toFeatures: roadsFrom,
};

function roadsFrom(elements: readonly OsmElement[], bbox: BoundingBox): Road[] {
    const roads: Road[] = [];
    for (const element of elements) {
        if (element.type !== 'way' || isUnderground(element.tags)) continue;
        const roadClass = roadClassOf(element.tags);
        if (!roadClass) continue;
        const id = osmElementId(element);
        for (const line of clipLine(element.geometry, bbox)) roads.push({ id, roadClass, line });
    }
    return roads;
}

function roadClassOf(tags: OsmTags): RoadClass | undefined {
    const highway = tags.highway?.replace(/_link$/, '');
    return (ROAD_CLASSES as readonly string[]).includes(highway ?? '') ? (highway as RoadClass) : undefined;
}

/** Tunnels (any `tunnel` but `no`) and avalanche galleries (`covered=yes`). */
export function isUnderground(tags: OsmTags): boolean {
    return (tags.tunnel !== undefined && tags.tunnel !== 'no') || tags.covered === 'yes';
}
