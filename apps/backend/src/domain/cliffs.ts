import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';

/**
 * A cliff from OSM (FR-FEAT-012), mapped as the top edge of the rock face; by OSM convention the lower side lies to
 * the right of the line direction. OSM carries no height for them.
 */
export interface Cliff {
    id: string;
    /** Clipped to the box; a cliff leaving and re-entering it yields one cliff per piece. */
    line: LonLat[];
}

/** Cliffs in the box (ways only). */
export const CLIFFS_LAYER: MapLayerDefinition<Cliff> = {
    id: 'cliffs',
    version: 1,
    selectors: [{ types: ['way'], key: 'natural', value: 'cliff' }],
    toFeatures: cliffsFrom,
};

function cliffsFrom(elements: readonly OsmElement[], bbox: BoundingBox): Cliff[] {
    const cliffs: Cliff[] = [];
    for (const element of elements) {
        if (element.type !== 'way' || element.tags.natural !== 'cliff') continue;
        const id = osmElementId(element);
        for (const line of clipLine(element.geometry, bbox)) cliffs.push({ id, line });
    }
    return cliffs;
}
