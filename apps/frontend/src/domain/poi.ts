import type { GeoPoint } from './geo';

export type PoiCategory = 'gastronomy' | 'ski-services' | 'transport' | 'safety';

/** A point of interest from OSM (FR-FEAT-017): `kind` is the OSM tag value, e.g. `restaurant`, `alpine_hut`. */
export interface Poi {
    id: string;
    category: PoiCategory;
    kind: string;
    /** The node, or the centre of a mapped area (e.g. a hut's outline). */
    position: GeoPoint;
    name?: string;
    /** Gastronomy only, when mapped: OSM `cuisine` values, the main one first. */
    cuisines?: string[];
}

export interface Pois {
    pois: Poi[];
    attribution: string;
}
