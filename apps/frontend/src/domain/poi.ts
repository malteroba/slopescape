import type { GeoPoint } from './geo';

export type PoiCategory = 'gastronomy' | 'ski-services' | 'transport' | 'safety';

/** A point of interest from OSM (FR-FEAT-017): `kind` is the OSM tag value, e.g. `restaurant`, `bus_stop`. */
export interface Poi {
    id: string;
    category: PoiCategory;
    kind: string;
    /** The node, or the centre of a mapped area (e.g. a hut's outline). */
    position: GeoPoint;
    name?: string;
    /** Gastronomy only, when mapped: OSM `cuisine` values, the main one first. */
    cuisines?: string[];
    /** Parking only, when mapped: OSM `parking`, e.g. `surface`, `underground`, `multi-storey`, `street_side`. */
    parkingType?: string;
    /** Parking only, when mapped: number of spaces. */
    capacity?: number;
    /** Parking only, when mapped: whether parking costs. */
    fee?: boolean;
    /** Parking only, when mapped: who runs it (OSM `operator`), e.g. a hotel. */
    operator?: string;
}

export interface Pois {
    pois: Poi[];
    attribution: string;
}
