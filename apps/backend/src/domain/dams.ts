import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmTags, isClosedRing, osmElementId } from './osm-element';
import { assembleRings } from './osm-geometry';

/** A dam wall from OSM mapped with its footprint (FR-FEAT-025). */
export interface Dam {
    /** OSM element; a multipolygon yields one dam per ring, all with the relation's ID. */
    id: string;
    /** Open ring (last point ≠ first). */
    ring: LonLat[];
}

/** Dams filled up from loose material: broad banks, whose shape the elevation data shows well. */
const EMBANKMENT_TYPES = /embankment|earth|rock.?fill|fill.?dam|tailings/i;
const EMBANKMENT_MATERIALS = new Set(['earth', 'soil', 'ground', 'dirt', 'grass', 'gravel', 'sand', 'clay', 'rock', 'rockfill']);

/**
 * Dams with a footprint (closed ways and multipolygons) that lie in the box as a whole: a part of a wall does not show its
 * shape. Dams mapped as a line only are left out, as OSM says nothing about their width then.
 */
export const DAMS_LAYER: MapLayerDefinition<Dam> = {
    id: 'dams',
    version: 1,
    selectors: [{ types: ['way', 'relation'], key: 'waterway', value: 'dam' }],
    toFeatures: damsFrom,
};

function damsFrom(elements: readonly OsmElement[], bbox: BoundingBox): Dam[] {
    return elements.flatMap((element) => {
        if (element.tags.waterway !== 'dam' || isEmbankment(element.tags)) return [];
        return footprints(element)
            .filter((ring) => ring.every(([lon, lat]) => bbox.contains({ lon, lat })))
            .map((ring) => ({ id: osmElementId(element), ring: ring.slice(0, -1) }));
    });
}

function footprints(element: OsmElement): (readonly LonLat[])[] {
    if (element.type === 'way') return isClosedRing(element.geometry) ? [element.geometry] : [];
    if (element.type === 'node' || element.tags.type !== 'multipolygon') return [];
    return assembleRings(element.members.filter(({ type, role }) => type !== 'node' && role !== 'inner').map(({ geometry }) => geometry));
}

const isEmbankment = (tags: OsmTags): boolean =>
    EMBANKMENT_TYPES.test(`${tags['dam:type'] ?? ''} ${tags.dam ?? ''}`) ||
    EMBANKMENT_MATERIALS.has(tags.material?.trim().toLowerCase() ?? '');
