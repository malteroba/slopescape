import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmTags, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';

/** Main road classes (OSM `highway`), widest first; `*_link` ramps count as their class. */
export const ROAD_CLASSES = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/** `gallery`: roofed on the surface, against avalanches and rockfall; `tunnel`: below the surface; `bridge`: above it. */
export type RoadStructure = 'tunnel' | 'gallery' | 'bridge';

/** A main road from OSM (FR-FEAT-014), mapped as a line. */
export interface Road {
    id: string;
    roadClass: RoadClass;
    /** Set where the road does not run on the open surface (FR-FEAT-022, FR-FEAT-024). */
    structure?: RoadStructure;
    /** Clipped to the box; a road leaving and re-entering it yields one road per piece. */
    line: LonLat[];
}

/** Main roads in the box (ways only), tunnels, galleries and bridges marked; without passages through buildings. */
export const ROADS_LAYER: MapLayerDefinition<Road> = {
    id: 'roads',
    version: 3,
    selectors: ROAD_CLASSES.flatMap((roadClass) => [
        { types: ['way'] as const, key: 'highway', value: roadClass },
        { types: ['way'] as const, key: 'highway', value: `${roadClass}_link` },
    ]),
    toFeatures: roadsFrom,
};

function roadsFrom(elements: readonly OsmElement[], bbox: BoundingBox): Road[] {
    const roads: Road[] = [];
    for (const element of elements) {
        if (element.type !== 'way' || isBuildingPassage(element.tags)) continue;
        const roadClass = roadClassOf(element.tags);
        if (!roadClass) continue;
        const id = osmElementId(element);
        const structure = roadStructureOf(element.tags);
        for (const line of clipLine(element.geometry, bbox)) roads.push({ id, roadClass, ...(structure && { structure }), line });
    }
    return roads;
}

function roadClassOf(tags: OsmTags): RoadClass | undefined {
    const highway = tags.highway?.replace(/_link$/, '');
    return (ROAD_CLASSES as readonly string[]).includes(highway ?? '') ? (highway as RoadClass) : undefined;
}

export const isBuildingPassage = (tags: OsmTags): boolean => tags.tunnel === 'building_passage';

/** `tunnel` values of roads that are roofed, but lie on the surface. */
const GALLERY_VALUES = new Set(['avalanche_protector', 'gallery', 'covered']);

/**
 * Tunnel (any other `tunnel` but `no`), gallery (`covered=yes` without a tunnel, too) or bridge (any `bridge` but `no`; a
 * roofed one counts as a gallery); undefined on the open surface.
 */
export function roadStructureOf(tags: OsmTags): RoadStructure | undefined {
    if (tags.tunnel !== undefined && tags.tunnel !== 'no') return GALLERY_VALUES.has(tags.tunnel) ? 'gallery' : 'tunnel';
    if (tags.covered === 'yes') return 'gallery';
    return tags.bridge !== undefined && tags.bridge !== 'no' ? 'bridge' : undefined;
}

/** Tunnels, galleries and passages through buildings. */
export function isUnderground(tags: OsmTags): boolean {
    const structure = roadStructureOf(tags);
    return structure === 'tunnel' || structure === 'gallery';
}
