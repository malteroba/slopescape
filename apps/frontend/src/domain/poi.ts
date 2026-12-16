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
    /** Parking only, when mapped as a positive whole number: OSM `capacity:disabled`. */
    disabledSpaces?: number;
    /** Parking only, when mapped: OSM `charge`, e.g. `2 EUR/hour; 13 EUR/day`. */
    charge?: string;
    /** Parking only, when mapped: OSM `opening_hours`, e.g. `24/7`. */
    openingHours?: string;
    /** Parking only, when mapped: OSM `access` (lower case), e.g. `yes`, `customers`, `permit`. */
    access?: string;
    /** Parking only: `park_ride` other than `no`. */
    parkRide?: boolean;
    /** Parking, bus stops and stations, when mapped: who runs it (OSM `operator`), e.g. a hotel or a bus company. */
    operator?: string;
    /** Bus stops and stations, when mapped: the transport network, e.g. `VVT`. */
    network?: string;
    /** Bus stops and stations, when mapped: the lines stopping there. */
    routeRefs?: string[];
    /** Bus stops and stations, when mapped. */
    shelter?: boolean;
    bench?: boolean;
    lit?: boolean;
    /** Bus stops and stations, when mapped: a live display, a printed timetable or none. */
    departuresBoard?: 'realtime' | 'timetable' | 'none';
    /** Bus stops and stations, when mapped. */
    wheelchair?: 'yes' | 'limited' | 'no';
}

export interface Pois {
    pois: Poi[];
    attribution: string;
}
