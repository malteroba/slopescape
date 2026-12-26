import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmTags, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';
import { type RoadStructure, isBuildingPassage, isUnderground, roadStructureOf } from './roads';

/** Minor roads, tracks and paths (OSM `highway`), widest first. */
export const PATH_CLASSES = ['residential', 'unclassified', 'service', 'track', 'path', 'footway'] as const;
export type PathClass = (typeof PATH_CLASSES)[number];

/** A minor road, track or path from OSM (FR-FEAT-018), mapped as a line. */
export interface Path {
    id: string;
    pathClass: PathClass;
    /** Set for minor roads that do not run on the open surface (FR-FEAT-022, FR-FEAT-024). */
    structure?: RoadStructure;
    /** Clipped to the box; a path leaving and re-entering it yields one path per piece. */
    line: LonLat[];
}

/** `service` roads that are only lanes of a parking lot or private driveways. */
const MINOR_SERVICE = new Set(['parking_aisle', 'driveway']);

/**
 * Classes whose tunnels and galleries are kept. Those of service roads are mostly rescue tunnels and garages, and tracks
 * and paths are not shown.
 */
const CLASSES_WITH_STRUCTURES: ReadonlySet<PathClass> = new Set(['residential', 'unclassified']);

/**
 * Minor roads, tracks and paths in the box (ways only), without parking aisles and driveways; tunnels and galleries only
 * of residential and unclassified roads; bridges marked.
 */
export const PATHS_LAYER: MapLayerDefinition<Path> = {
    id: 'paths',
    version: 3,
    selectors: PATH_CLASSES.map((pathClass) => ({ types: ['way'] as const, key: 'highway', value: pathClass })),
    toFeatures: pathsFrom,
};

function pathsFrom(elements: readonly OsmElement[], bbox: BoundingBox): Path[] {
    const paths: Path[] = [];
    for (const element of elements) {
        if (element.type !== 'way' || isMinorService(element.tags)) continue;
        const pathClass = PATH_CLASSES.find((c) => c === element.tags.highway);
        if (!pathClass) continue;
        if (isUnderground(element.tags) && (!CLASSES_WITH_STRUCTURES.has(pathClass) || isBuildingPassage(element.tags))) continue;
        const id = osmElementId(element);
        const structure = roadStructureOf(element.tags);
        for (const line of clipLine(element.geometry, bbox)) paths.push({ id, pathClass, ...(structure && { structure }), line });
    }
    return paths;
}

const isMinorService = (tags: OsmTags): boolean => tags.highway === 'service' && MINOR_SERVICE.has(tags.service ?? '');
