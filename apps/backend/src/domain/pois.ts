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
        pois.push({ id: osmElementId(element), ...match, position, ...(name !== undefined && { name }) });
    }
    return pois;
}

function poiTag(tags: OsmTags): { category: PoiCategory; kind: string } | undefined {
    for (const category of POI_CATEGORIES) {
        const tag = POI_TAGS[category].find(([key, value]) => tags[key] === value);
        if (tag) return { category, kind: tag[1] };
    }
    return undefined;
}

const isPrivate = (tags: OsmTags): boolean => tags.access === 'private' || tags.access === 'no';
