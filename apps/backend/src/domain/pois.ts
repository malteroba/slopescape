import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmSelector, type OsmTags, elementPosition, nameOf, osmElementId } from './osm-element';

export const POI_CATEGORIES = ['gastronomy', 'ski-services', 'transport', 'safety'] as const;
export type PoiCategory = (typeof POI_CATEGORIES)[number];

/** Category and OSM tags (`key=value`) of every point of interest; the value is the POI's `kind`. */
const POI_TAGS: Readonly<Record<PoiCategory, readonly (readonly [string, string])[]>> = {
    'gastronomy': [
        ['amenity', 'restaurant'],
        ['amenity', 'cafe'],
        ['amenity', 'bar'],
        ['amenity', 'pub'],
        ['amenity', 'fast_food'],
        ['amenity', 'biergarten'],
        ['tourism', 'alpine_hut'],
        ['tourism', 'wilderness_hut'],
    ],
    'ski-services': [
        ['shop', 'ski'],
        ['amenity', 'ski_rental'],
        ['amenity', 'ski_school'],
    ],
    'transport': [
        ['amenity', 'parking'],
        ['amenity', 'fuel'],
        ['highway', 'bus_stop'],
        ['railway', 'station'],
    ],
    'safety': [
        ['emergency', 'mountain_rescue'],
        ['emergency', 'defibrillator'],
        ['amenity', 'first_aid'],
        ['amenity', 'doctors'],
        ['amenity', 'pharmacy'],
    ],
};

/** A point of interest from OSM (FR-FEAT-017): `kind` is the OSM tag value, e.g. `restaurant` or `parking`. */
export interface Poi {
    id: string;
    category: PoiCategory;
    kind: string;
    /** The node, or the centre of a mapped area (e.g. a parking lot or a hut's outline). */
    position: LonLat;
    name?: string;
    /** Gastronomy only: OSM `cuisine` values in their mapped order (the main one first), e.g. `['italian', 'pizza']`. */
    cuisines?: string[];
    /** Parking only, when mapped: OSM `parking`, e.g. `surface`, `underground`, `multi-storey`, `street_side`. */
    parkingType?: string;
    /** Parking only, when mapped as a whole number: OSM `capacity` (spaces). */
    capacity?: number;
    /** Parking only, when mapped as `yes` or `no`: OSM `fee`. */
    fee?: boolean;
    /** Parking only, when mapped: OSM `operator`, e.g. a hotel running it. */
    operator?: string;
}

/** Points of interest mapped as nodes or ways; private parking lots are left out. */
export const POIS_LAYER: MapLayerDefinition<Poi> = {
    id: 'pois',
    selectors: Object.values(POI_TAGS).flatMap((tags) => tags.map(([key, value]): OsmSelector => ({ types: ['node', 'way'], key, value }))),
    toFeatures: poisFrom,
};

function poisFrom(elements: readonly OsmElement[], bbox: BoundingBox): Poi[] {
    const pois: Poi[] = [];
    for (const element of elements) {
        if (element.type === 'relation' || isPrivate(element.tags)) continue;
        const match = poiTag(element.tags);
        const position = elementPosition(element);
        if (!match || !position || !bbox.contains({ lon: position[0], lat: position[1] })) continue;
        const name = nameOf(element.tags);
        const cuisines = match.category === 'gastronomy' ? cuisinesOf(element.tags) : [];
        pois.push({
            id: osmElementId(element),
            ...match,
            position,
            ...(name !== undefined && { name }),
            ...(cuisines.length > 0 && { cuisines }),
            ...(match.kind === 'parking' && parkingOf(element.tags)),
        });
    }
    return pois;
}

/** Kinds that win over the other tags of their category: a restaurant mapped as an alpine hut is a hut. */
const PREFERRED_KINDS: ReadonlySet<string> = new Set(['alpine_hut', 'wilderness_hut']);

function poiTag(tags: OsmTags): { category: PoiCategory; kind: string } | undefined {
    for (const category of POI_CATEGORIES) {
        const matches = POI_TAGS[category].filter(([key, value]) => tags[key] === value);
        const tag = matches.find(([, value]) => PREFERRED_KINDS.has(value)) ?? matches[0];
        if (tag) return { category, kind: tag[1] };
    }
    return undefined;
}

/** `cuisine=italian;pizza` → `['italian', 'pizza']` (lower case, blanks dropped). */
function cuisinesOf(tags: OsmTags): string[] {
    return (tags.cuisine ?? '')
        .split(';')
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value.length > 0);
}

/** Type, capacity, fee and operator of a parking lot, where mapped. */
function parkingOf(tags: OsmTags): Pick<Poi, 'parkingType' | 'capacity' | 'fee' | 'operator'> {
    const parkingType = tags.parking?.trim().toLowerCase();
    const capacity = /^\d+$/.test(tags.capacity?.trim() ?? '') ? Number(tags.capacity!.trim()) : undefined;
    const fee = tags.fee === 'yes' ? true : tags.fee === 'no' ? false : undefined;
    const operator = tags.operator?.trim();
    return {
        ...(parkingType && { parkingType }),
        ...(capacity !== undefined && { capacity }),
        ...(fee !== undefined && { fee }),
        ...(operator && { operator }),
    };
}

const isPrivate = (tags: OsmTags): boolean => tags.access === 'private' || tags.access === 'no';
