import type { GeoPoint } from '@/domain/shared/geo';

export type PoiCategory = 'gastronomy' | 'ski-services' | 'transport' | 'safety';

export type DietOffer = 'only' | 'yes' | 'limited' | 'no';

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
    /** Gastronomy, ski services and safety, when mapped: its website, an http(s) URL. */
    website?: string;
    /** Gastronomy, ski services and safety, when mapped: its phone number as mapped, e.g. `+43 5510 123`. */
    phone?: string;
    /** Gastronomy only, when mapped: whether it has seats outside (a terrace). */
    outdoorSeating?: boolean;
    /** Gastronomy only, when mapped: whether it serves vegetarian dishes (`only` such dishes, `limited` choice). */
    vegetarian?: DietOffer;
    /** Gastronomy only, when mapped: whether it serves vegan dishes. */
    vegan?: DietOffer;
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
    /** Parking, gastronomy, ski services and safety, when mapped: OSM `opening_hours`, e.g. `24/7` or `Mo-Su 09:00-17:00`. */
    openingHours?: string;
    /** Parking only, when mapped: OSM `access` (lower case), e.g. `yes`, `customers`, `permit`. */
    access?: string;
    /** Parking only: `park_ride` other than `no`. */
    parkRide?: boolean;
    /** Parking, bus stops, stations, ski services and safety, when mapped: who runs it (OSM `operator`), e.g. a hotel or a bus company. */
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
    /** Bus stops, stations, gastronomy, ski services and safety, when mapped. */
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

export interface Pois {
    pois: Poi[];
    attribution: string;
}
