import type { LonLatDto } from './ski-features';

export const BUILDING_CATEGORIES = ['lift-station', 'hut', 'accommodation', 'religious', 'residential', 'outbuilding', 'other'] as const;
export type BuildingCategory = (typeof BUILDING_CATEGORIES)[number];

/** A mapped footprint (outer ring, not closed) or a point without one, e.g. a lift station mapped as a node. */
export type BuildingShapeDto =
    | { type: 'footprint'; ring: LonLatDto[] }
    | {
          type: 'point';
          position: LonLatDto;
          /** Direction of the lift at the station in degrees clockwise from north, if known. */
          bearingDeg?: number;
      };

export interface BuildingDto {
    /** OSM element, e.g. `way/123`. */
    id: string;
    category: BuildingCategory;
    shape: BuildingShapeDto;
    name?: string;
    /** Metres above the ground (OSM `height`). */
    height?: number;
    /** Storeys above the ground (OSM `building:levels`). */
    levels?: number;
}

export const LAND_COVER_AREA_KINDS = ['forest', 'scrub', 'grassland', 'rock', 'scree', 'glacier', 'water'] as const;
export type LandCoverAreaKind = (typeof LAND_COVER_AREA_KINDS)[number];

export const WATERWAY_KINDS = ['river', 'stream'] as const;
export type WaterwayKind = (typeof WATERWAY_KINDS)[number];

/**
 * Land cover clipped to the requested box: an area with open rings (combined even-odd, so holes and several parts
 * need no roles) or a waterway line. A line leaving and re-entering the box yields one feature per piece.
 */
export type LandCoverDto =
    | { id: string; type: 'area'; kind: LandCoverAreaKind; rings: LonLatDto[][] }
    | { id: string; type: 'line'; kind: WaterwayKind; line: LonLatDto[] };

export const LEAF_TYPES = ['broadleaved', 'needleleaved'] as const;
export type LeafType = (typeof LEAF_TYPES)[number];

/** A single tree or a row of trees (line clipped to the box); `leafType` and `height` (metres) only if mapped. */
export type TreeDto = { id: string; leafType?: LeafType; height?: number } & (
    { type: 'tree'; position: LonLatDto } | { type: 'row'; line: LonLatDto[] }
);

/** An avalanche barrier (snow bridge, snow net, fence) as a line clipped to the box. */
export interface AvalancheBarrierDto {
    id: string;
    line: LonLatDto[];
}

/** Main road class (OSM `highway`, ramps counted as their class). */
export type RoadClassDto = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary';

/** A main road on the surface (no tunnels or galleries) as a line clipped to the box. */
export interface RoadDto {
    id: string;
    roadClass: RoadClassDto;
    line: LonLatDto[];
}

/** A cliff as its top edge clipped to the box; the lower side lies to the right of the line direction. */
export interface CliffDto {
    id: string;
    line: LonLatDto[];
}

/** Feature type of every map layer served by `GET /api/v1/layers/{layer}`. */
export interface MapLayerFeatureDtos {
    'buildings': BuildingDto;
    'landcover': LandCoverDto;
    'trees': TreeDto;
    'avalanche-barriers': AvalancheBarrierDto;
    'cliffs': CliffDto;
    'roads': RoadDto;
}

export type MapLayerId = keyof MapLayerFeatureDtos;

export const MAP_LAYER_IDS = [
    'buildings',
    'landcover',
    'trees',
    'avalanche-barriers',
    'cliffs',
    'roads',
] as const satisfies readonly MapLayerId[];

/** Response of `GET /api/v1/layers/{layer}?bbox=…`: the layer's objects intersecting the bounding box. */
export interface MapLayerDto<L extends MapLayerId = MapLayerId> {
    layer: L;
    features: MapLayerFeatureDtos[L][];
    attribution: string;
}
