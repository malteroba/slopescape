import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmSelector, type OsmTags, isClosedRing, osmElementId } from './osm-element';
import { assembleRings, clipLine, clipRing } from './osm-geometry';

export const LAND_COVER_AREA_KINDS = ['forest', 'scrub', 'grassland', 'rock', 'scree', 'glacier', 'water'] as const;
export type LandCoverAreaKind = (typeof LAND_COVER_AREA_KINDS)[number];

export const WATERWAY_KINDS = ['river', 'stream'] as const;
export type WaterwayKind = (typeof WATERWAY_KINDS)[number];

export type LandCover =
    | {
          id: string;
          type: 'area';
          kind: LandCoverAreaKind;
          /** Open rings (last point ≠ first), clipped to the box; holes and parts are combined even-odd. */
          rings: LonLat[][];
      }
    | { id: string; type: 'line'; kind: WaterwayKind; line: LonLat[] };

const AREA_TAGS: Readonly<Record<string, Readonly<Record<string, LandCoverAreaKind>>>> = {
    natural: {
        wood: 'forest',
        scrub: 'scrub',
        heath: 'scrub',
        grassland: 'grassland',
        bare_rock: 'rock',
        scree: 'scree',
        shingle: 'scree',
        glacier: 'glacier',
        water: 'water',
    },
    landuse: { forest: 'forest', meadow: 'grassland', grass: 'grassland', reservoir: 'water', basin: 'water' },
    waterway: { riverbank: 'water' },
};

/** Kind of an area by its OSM tags; `natural` wins over `landuse` (`specs/05-data-sources.md`, "Land cover"). */
export function classifyLandCover(tags: OsmTags): LandCoverAreaKind | undefined {
    for (const [key, values] of Object.entries(AREA_TAGS)) {
        const kind = values[tags[key] ?? ''];
        if (kind) return kind;
    }
    return undefined;
}

function waterwayKind(tags: OsmTags): WaterwayKind | undefined {
    if (tags.tunnel === 'culvert' || tags.tunnel === 'yes') return undefined;
    return (WATERWAY_KINDS as readonly string[]).includes(tags.waterway ?? '') ? (tags.waterway as WaterwayKind) : undefined;
}

const SELECTORS: OsmSelector[] = [
    ...Object.entries(AREA_TAGS).flatMap(([key, values]) =>
        Object.keys(values).map((value): OsmSelector => ({ types: ['way', 'relation'], key, value }))
    ),
    ...WATERWAY_KINDS.map((value): OsmSelector => ({ types: ['way'], key: 'waterway', value })),
];

/** Areas such as forest, rock and water plus rivers and streams, clipped to the box (FR-FEAT-009). */
export const LAND_COVER_LAYER: MapLayerDefinition<LandCover> = {
    id: 'landcover',
    version: 1,
    selectors: SELECTORS,
    toFeatures: landCoverFrom,
};

function landCoverFrom(elements: readonly OsmElement[], bbox: BoundingBox): LandCover[] {
    const features: LandCover[] = [];
    for (const element of elements) {
        if (element.type === 'node') continue;
        const id = osmElementId(element);
        const kind = classifyLandCover(element.tags);
        if (kind) {
            const rings = areaRings(element)
                .map((ring) => clipRing(ring, bbox))
                .filter((ring) => ring.length > 0);
            if (rings.length > 0) features.push({ id, type: 'area', kind, rings });
            continue;
        }
        const waterway = element.type === 'way' ? waterwayKind(element.tags) : undefined;
        if (waterway && element.type === 'way') {
            for (const line of clipLine(element.geometry, bbox)) features.push({ id, type: 'line', kind: waterway, line });
        }
    }
    return features;
}

function areaRings(element: Exclude<OsmElement, { type: 'node' }>): (readonly LonLat[])[] {
    if (element.type === 'way') return isClosedRing(element.geometry) ? [element.geometry] : [];
    if (element.tags.type !== 'multipolygon') return [];
    return assembleRings(element.members.filter((member) => member.type !== 'node').map((member) => member.geometry));
}
