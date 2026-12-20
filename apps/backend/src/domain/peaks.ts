import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, nameOf, osmElementId } from './osm-element';

export const PEAK_KINDS = ['peak', 'saddle'] as const;
export type PeakKind = (typeof PEAK_KINDS)[number];

/** A summit or a pass from OSM (FR-FEAT-015); `name` and `elevationM` only if mapped. */
export interface Peak {
    id: string;
    kind: PeakKind;
    position: LonLat;
    name?: string;
    elevationM?: number;
}

/** Highest plausible summit height; guards against values in feet or typos. */
const MAX_ELEVATION_M = 9000;

/** OSM `ele` in metres, e.g. `2526`, `2526.4`, `2526 m`, `2526,4`; undefined if not plausible. */
export function parseElevation(value: string | undefined): number | undefined {
    const match = value
        ?.trim()
        .replace(',', '.')
        .match(/^(-?\d+(?:\.\d+)?)\s*m?$/);
    if (!match) return undefined;
    const elevation = Number(match[1]);
    return elevation > -500 && elevation <= MAX_ELEVATION_M ? elevation : undefined;
}

/** Peaks (`natural=peak`) and saddles (`natural=saddle`) mapped as nodes in the box. */
export const PEAKS_LAYER: MapLayerDefinition<Peak> = {
    id: 'peaks',
    version: 1,
    selectors: PEAK_KINDS.map((kind) => ({ types: ['node'] as const, key: 'natural', value: kind })),
    toFeatures: peaksFrom,
};

function peaksFrom(elements: readonly OsmElement[], bbox: BoundingBox): Peak[] {
    const peaks: Peak[] = [];
    for (const element of elements) {
        if (element.type !== 'node') continue;
        const kind = PEAK_KINDS.find((k) => k === element.tags.natural);
        const [lon, lat] = element.position;
        if (!kind || !bbox.contains({ lon, lat })) continue;
        const name = nameOf(element.tags);
        const elevationM = parseElevation(element.tags.ele);
        peaks.push({
            id: osmElementId(element),
            kind,
            position: element.position,
            ...(name !== undefined && { name }),
            ...(elevationM !== undefined && { elevationM }),
        });
    }
    return peaks;
}
