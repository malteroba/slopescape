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

/** `gallery`: roofed on the surface; `tunnel`: below the surface; `bridge`: above it. */
export type RoadStructureDto = 'tunnel' | 'gallery' | 'bridge';

/** A main road as a line clipped to the box. */
export interface RoadDto {
    id: string;
    roadClass: RoadClassDto;
    /** Only where the road does not run on the open surface. */
    structure?: RoadStructureDto;
    line: LonLatDto[];
}

export type PeakKindDto = 'peak' | 'saddle';

/** A summit or pass (OSM node); `name` and `elevationM` (OSM `ele`) only if mapped. */
export interface PeakDto {
    id: string;
    kind: PeakKindDto;
    position: LonLatDto;
    name?: string;
    elevationM?: number;
}

/** OSM `place` value; `locality` is a named spot without inhabitants. */
export type PlaceKindDto = 'city' | 'town' | 'village' | 'hamlet' | 'isolated_dwelling' | 'locality';

/** A named place (OSM node). */
export interface PlaceDto {
    id: string;
    kind: PlaceKindDto;
    name: string;
    position: LonLatDto;
}

export type PoiCategoryDto = 'gastronomy' | 'ski-services' | 'transport' | 'safety';

/** OSM `diet:*`: whether a restaurant serves such dishes (`only` such dishes, `limited` choice). */
export type DietOfferDto = 'only' | 'yes' | 'limited' | 'no';

/** A point of interest: `kind` is the OSM tag value (e.g. `restaurant`, `parking`); areas are given by their centre. */
export interface PoiDto {
    id: string;
    category: PoiCategoryDto;
    kind: string;
    position: LonLatDto;
    name?: string;
    /** Gastronomy only, when mapped: OSM `cuisine` values, the main one first (e.g. `['italian', 'pizza']`). */
    cuisines?: string[];
    /** Gastronomy, ski services and safety, when mapped: OSM `website`, else `contact:website`, else `url`, as an http(s) URL. */
    website?: string;
    /** Gastronomy, ski services and safety, when mapped: OSM `phone`, else `contact:phone`, else `contact:mobile` (the first value). */
    phone?: string;
    /** Gastronomy only, when mapped as `yes` or `no`: OSM `outdoor_seating` (a terrace). */
    outdoorSeating?: boolean;
    /** Gastronomy only, when mapped: OSM `diet:vegetarian`. */
    vegetarian?: DietOfferDto;
    /** Gastronomy only, when mapped: OSM `diet:vegan`. */
    vegan?: DietOfferDto;
    /** Parking only, when mapped: OSM `parking` (e.g. `surface`, `underground`, `multi-storey`, `street_side`). */
    parkingType?: string;
    /** Parking only, when mapped as a whole number: spaces (OSM `capacity`). */
    capacity?: number;
    /** Parking only, when mapped as `yes` or `no`: whether parking costs (OSM `fee`). */
    fee?: boolean;
    /** Parking only, when mapped as a positive whole number: OSM `capacity:disabled`. */
    disabledSpaces?: number;
    /** Parking only, when mapped: OSM `charge`, e.g. `2 EUR/hour; 13 EUR/day`. */
    charge?: string;
    /** Parking, gastronomy, ski services and safety, when mapped: OSM `opening_hours`, e.g. `24/7` or `Mo-Su 09:00-17:00`. */
    openingHours?: string;
    /** Parking only, when mapped: OSM `access` (lower case), e.g. `yes`, `customers`, `permit`. */
    access?: string;
    /** Parking only: `park_ride` other than `no`. */
    parkRide?: boolean;
    /** Parking, bus stops, stations, ski services and safety, when mapped: OSM `operator` (e.g. a hotel, `Österreichische Postbus AG`). */
    operator?: string;
    /** Bus stops and stations, when mapped: OSM `network:short`, else `network` (e.g. `VVT`). */
    network?: string;
    /** Bus stops and stations, when mapped: the lines stopping there (OSM `route_ref`). */
    routeRefs?: string[];
    /** Bus stops and stations, when mapped as `yes` or `no`. */
    shelter?: boolean;
    bench?: boolean;
    lit?: boolean;
    /** Bus stops and stations, when mapped: a live display, a printed timetable or none. */
    departuresBoard?: 'realtime' | 'timetable' | 'none';
    /** Bus stops, stations, gastronomy, ski services and safety, when mapped: OSM `wheelchair`. */
    wheelchair?: 'yes' | 'limited' | 'no';
    /** Ski services and safety, when mapped: OSM `email`, else `contact:email` (the first value). */
    email?: string;
    /** Ski services and safety, when mapped: OSM `addr:*` as one line, e.g. `Römerweg 2, 5562 Obertauern`. */
    address?: string;
    /** Ski services and safety, when mapped: OSM `contact:facebook`, else `facebook`, as an http(s) URL. */
    facebook?: string;
    /** Ski services only, when mapped: OSM `brand`, e.g. `Intersport`. */
    brand?: string;
    /** Ski services only, when mapped: what is rented out (OSM `rental`, lower case), e.g. `['ski', 'snowboard']`. */
    rentals?: string[];
    /** Ski services only, when mapped as `yes` or `no`: OSM `ski:repair`. */
    repair?: boolean;
    /** Ski services only, when mapped: OSM `sport` (lower case), e.g. `['skiing', 'snowboard']`. */
    sports?: string[];
    /** Safety only, when mapped: where the defibrillator hangs (OSM `defibrillator:location`), e.g. `Beside the ticket office`. */
    locationNote?: string;
    /** Safety only, when mapped as `yes` or `no`: OSM `indoor`. */
    indoor?: boolean;
    /** Safety only, when mapped: OSM `healthcare:speciality` (lower case), e.g. `['general', 'orthopaedics']`. */
    specialities?: string[];
}

/** Minor road, track or path class (OSM `highway`). */
export type PathClassDto = 'residential' | 'unclassified' | 'service' | 'track' | 'path' | 'footway';

/** A minor road, track or path as a line clipped to the box. */
export interface PathDto {
    id: string;
    pathClass: PathClassDto;
    /** Only for residential and unclassified roads where they do not run on the open surface. */
    structure?: RoadStructureDto;
    line: LonLatDto[];
}

/** A cliff as its top edge clipped to the box; the lower side lies to the right of the line direction. */
export interface CliffDto {
    id: string;
    line: LonLatDto[];
}

/** A dam wall by its footprint (outer ring, not closed); only dams lying in the box as a whole. */
export interface DamDto {
    id: string;
    ring: LonLatDto[];
}

/** A stop of a bus route: an OSM node mapped as its stop or platform. */
export interface BusRouteStopDto {
    /** OSM node, e.g. `node/123`; a platform has the id of its bus stop in the `pois` layer. */
    id: string;
    position: LonLatDto;
}

/** One direction of a bus line from an OSM route relation, as far as it runs through the box. */
export interface BusRouteDto {
    /** OSM relation, e.g. `relation/123`. */
    id: string;
    /** Line number (OSM `ref`). */
    ref?: string;
    name?: string;
    /** First and last stop (OSM `from`, `to`; `to` else taken from the name after `=>`). */
    from?: string;
    to?: string;
    operator?: string;
    /** `network:short`, else `network` (no URLs). */
    network?: string;
    /** OSM `colour` as `#rrggbb`. */
    colour?: string;
    /** Stops and platforms inside the box. */
    stops: BusRouteStopDto[];
    /** The ways of the route clipped to the box. */
    lines: LonLatDto[][];
}

/** Feature type of every map layer served by `GET /api/v1/layers/{layer}`. */
export interface MapLayerFeatureDtos {
    'buildings': BuildingDto;
    'landcover': LandCoverDto;
    'trees': TreeDto;
    'avalanche-barriers': AvalancheBarrierDto;
    'cliffs': CliffDto;
    'dams': DamDto;
    'roads': RoadDto;
    'peaks': PeakDto;
    'places': PlaceDto;
    'pois': PoiDto;
    'paths': PathDto;
    'bus-routes': BusRouteDto;
}

export type MapLayerId = keyof MapLayerFeatureDtos;

export const MAP_LAYER_IDS = [
    'buildings',
    'landcover',
    'trees',
    'avalanche-barriers',
    'cliffs',
    'dams',
    'roads',
    'peaks',
    'places',
    'pois',
    'paths',
    'bus-routes',
] as const satisfies readonly MapLayerId[];

/** Response of `GET /api/v1/layers/{layer}?bbox=…`: the layer's objects intersecting the bounding box. */
export interface MapLayerDto<L extends MapLayerId = MapLayerId> {
    layer: L;
    features: MapLayerFeatureDtos[L][];
    attribution: string;
}
