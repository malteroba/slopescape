import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';

/** An avalanche barrier from OSM (FR-FEAT-011), mapped as a line; OSM carries no height or type for them. */
export interface AvalancheBarrier {
    id: string;
    /** Clipped to the box; a barrier leaving and re-entering it yields one barrier per piece. */
    line: LonLat[];
}

/** Avalanche fences, snow bridges and snow nets in the box (ways only). */
export const AVALANCHE_BARRIERS_LAYER: MapLayerDefinition<AvalancheBarrier> = {
    id: 'avalanche-barriers',
    version: 1,
    selectors: [
        { types: ['way'], key: 'fence', value: 'avalanche' },
        { types: ['way'], key: 'man_made', value: 'avalanche_protection' },
        { types: ['way'], key: 'avalanche_protection' },
    ],
    toFeatures: barriersFrom,
};

function barriersFrom(elements: readonly OsmElement[], bbox: BoundingBox): AvalancheBarrier[] {
    const barriers: AvalancheBarrier[] = [];
    for (const element of elements) {
        if (element.type !== 'way' || !isAvalancheBarrier(element.tags)) continue;
        const id = osmElementId(element);
        for (const line of clipLine(element.geometry, bbox)) barriers.push({ id, line });
    }
    return barriers;
}

function isAvalancheBarrier(tags: OsmElement['tags']): boolean {
    return tags.fence === 'avalanche' || tags.man_made === 'avalanche_protection' || tags.avalanche_protection !== undefined;
}
