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

/** OSM `diet:*` values that tell whether a restaurant serves such dishes. */
export const DIET_OFFERS = ['only', 'yes', 'limited', 'no'] as const;
export type DietOffer = (typeof DIET_OFFERS)[number];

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
    /** Gastronomy, ski services and safety, when mapped: OSM `website`, else `contact:website`, else `url`, as an http(s) URL. */
    website?: string;
    /** Gastronomy, ski services and safety, when mapped: OSM `phone`, else `contact:phone`, else `contact:mobile` (the first value). */
    phone?: string;
    /** Gastronomy only, when mapped as `yes` or `no`: OSM `outdoor_seating` (a terrace). */
    outdoorSeating?: boolean;
    /** Gastronomy only, when mapped: OSM `diet:vegetarian`. */
    vegetarian?: DietOffer;
    /** Gastronomy only, when mapped: OSM `diet:vegan`. */
    vegan?: DietOffer;
    /** Parking only, when mapped: OSM `parking`, e.g. `surface`, `underground`, `multi-storey`, `street_side`. */
    parkingType?: string;
    /** Parking only, when mapped as a whole number: OSM `capacity` (spaces). */
    capacity?: number;
    /** Parking only, when mapped as `yes` or `no`: OSM `fee`. */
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
    /** Parking, bus stops, stations, ski services and safety, when mapped: OSM `operator`, e.g. a hotel or `Österreichische Postbus AG`. */
    operator?: string;
    /** Bus stops and stations, when mapped: OSM `network:short`, else `network` (e.g. `VVT`); web addresses dropped. */
    network?: string;
    /** Bus stops and stations, when mapped: the lines stopping there (OSM `route_ref`, split at `;`). */
    routeRefs?: string[];
    /** Bus stops and stations, when mapped as `yes` or `no`: OSM `shelter`, `bench`, `lit`. */
    shelter?: boolean;
    bench?: boolean;
    lit?: boolean;
    /**
     * Bus stops and stations, when mapped: `realtime` (OSM `departures_board=realtime` or
     * `passenger_information_display=yes`), `timetable` (`departures_board=timetable|yes`) or `none` (`no`, `none`).
     */
    departuresBoard?: 'realtime' | 'timetable' | 'none';
    /** Bus stops, stations, gastronomy, ski services and safety, when mapped: OSM `wheelchair`. */
    wheelchair?: 'yes' | 'limited' | 'no';
    /** Ski services and safety, when mapped: OSM `email`, else `contact:email` (the first value). */
    email?: string;
    /** Ski services and safety, when mapped: OSM `addr:*` as one line, e.g. `Römerweg 2, 5562 Obertauern`. */
    address?: string;
    /** Ski services and safety, when mapped: OSM `contact:facebook`, else `facebook`, as an http(s) URL (a bare page name on facebook.com). */
    facebook?: string;
    /** Ski services only, when mapped: OSM `brand`, e.g. `Intersport`. */
    brand?: string;
    /** Ski services only, when mapped: what is rented out (OSM `rental`, split at `;`, lower case), e.g. `['ski', 'snowboard']`. */
    rentals?: string[];
    /** Ski services only, when mapped as `yes` or `no`: OSM `ski:repair`. */
    repair?: boolean;
    /** Ski services only, when mapped: OSM `sport` (split at `;`, lower case), e.g. `['skiing', 'snowboard']`. */
    sports?: string[];
    /** Safety only, when mapped: where the defibrillator hangs (OSM `defibrillator:location`), e.g. `Beside the ticket office`. */
    locationNote?: string;
    /** Safety only, when mapped as `yes` or `no`: OSM `indoor`. */
    indoor?: boolean;
    /** Safety only, when mapped: OSM `healthcare:speciality` (lower case), e.g. `['general', 'orthopaedics']`. */
    specialities?: string[];
}

/** Points of interest mapped as nodes or ways; private parking lots are left out. */
export const POIS_LAYER: MapLayerDefinition<Poi> = {
    id: 'pois',
    version: 1,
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
            ...(match.category === 'gastronomy' && gastronomyOf(element.tags)),
            ...(match.kind === 'parking' && parkingOf(element.tags)),
            ...((match.kind === 'bus_stop' || match.kind === 'station') && stopOf(element.tags)),
            ...(match.category === 'ski-services' && skiServiceOf(element.tags)),
            ...(match.category === 'safety' && safetyOf(element.tags)),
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
const cuisinesOf = (tags: OsmTags): string[] => listOf(tags.cuisine);

/** The `;`-separated values of a tag, lower case, blanks dropped. */
function listOf(value: string | undefined): string[] {
    return (value ?? '')
        .split(';')
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0);
}

/** Opening hours, contact, address, operator and wheelchair access, where mapped. */
function contactOf(
    tags: OsmTags
): Pick<Poi, 'openingHours' | 'website' | 'phone' | 'email' | 'facebook' | 'address' | 'operator' | 'wheelchair'> {
    const openingHours = tags.opening_hours?.trim();
    const website = websiteOf(tags);
    const phone = firstValue(tags.phone ?? tags['contact:phone'] ?? tags['contact:mobile']);
    const email = firstValue(tags.email ?? tags['contact:email']);
    const facebook = facebookOf(tags);
    const address = addressOf(tags);
    const operator = tags.operator?.trim();
    const wheelchair = wheelchairOf(tags);
    return {
        ...(openingHours && { openingHours }),
        ...(website && { website }),
        ...(phone && { phone }),
        ...(email && { email }),
        ...(facebook && { facebook }),
        ...(address && { address }),
        ...(operator && { operator }),
        ...(wheelchair && { wheelchair }),
    };
}

/** Contact, brand, rentals, repair and sports of a ski shop, rental or school, where mapped. */
function skiServiceOf(tags: OsmTags): Partial<Poi> {
    const brand = tags.brand?.trim();
    const rentals = listOf(tags.rental).filter((value) => value !== 'no');
    const repair = yesNo(tags['ski:repair']);
    const sports = listOf(tags.sport);
    return {
        ...contactOf(tags),
        ...(brand && { brand }),
        ...(rentals.length > 0 && { rentals }),
        ...(repair !== undefined && { repair }),
        ...(sports.length > 0 && { sports }),
    };
}

/** Contact, place and specialities of a doctor, pharmacy, defibrillator, first-aid or mountain-rescue post, where mapped. */
function safetyOf(tags: OsmTags): Partial<Poi> {
    const locationNote = tags['defibrillator:location']?.trim();
    const indoor = yesNo(tags.indoor);
    const specialities = listOf(tags['healthcare:speciality']);
    return {
        ...contactOf(tags),
        ...(locationNote && { locationNote }),
        ...(indoor !== undefined && { indoor }),
        ...(specialities.length > 0 && { specialities }),
    };
}

/** OSM `contact:facebook`, else `facebook`: a URL as it is, a bare page name on facebook.com. */
function facebookOf(tags: OsmTags): string | undefined {
    const value = firstValue(tags['contact:facebook'] ?? tags.facebook);
    if (value === undefined) return undefined;
    if (/^https?:\/\/|facebook\./i.test(value)) return websiteOf({ website: value });
    return /^[\w.-]+$/.test(value) ? `https://www.facebook.com/${value}` : undefined;
}

/** `addr:street` (else `addr:place`) and `addr:housenumber`, then `addr:postcode` and `addr:city`, e.g. `Römerweg 2, 5562 Obertauern`. */
function addressOf(tags: OsmTags): string | undefined {
    const join = (...parts: (string | undefined)[]): string =>
        parts
            .map((part) => part?.trim())
            .filter((part) => part)
            .join(' ');
    const street = join(tags['addr:street'] ?? tags['addr:place'], tags['addr:housenumber']);
    const town = join(tags['addr:postcode'], tags['addr:city']);
    const address = [street, town].filter((part) => part.length > 0).join(', ');
    return address.length > 0 ? address : undefined;
}

/** Type, capacity, fee and operator of a parking lot, where mapped. */
function gastronomyOf(
    tags: OsmTags
): Pick<Poi, 'openingHours' | 'website' | 'phone' | 'outdoorSeating' | 'wheelchair' | 'vegetarian' | 'vegan'> {
    const openingHours = tags.opening_hours?.trim();
    const website = websiteOf(tags);
    const phone = firstValue(tags.phone ?? tags['contact:phone'] ?? tags['contact:mobile']);
    const outdoorSeating = yesNo(tags.outdoor_seating);
    const wheelchair = wheelchairOf(tags);
    const vegetarian = dietOf(tags['diet:vegetarian']);
    const vegan = dietOf(tags['diet:vegan']);
    return {
        ...(openingHours && { openingHours }),
        ...(website && { website }),
        ...(phone && { phone }),
        ...(outdoorSeating !== undefined && { outdoorSeating }),
        ...(wheelchair && { wheelchair }),
        ...(vegetarian && { vegetarian }),
        ...(vegan && { vegan }),
    };
}

/** OSM `website`, else `contact:website`, else `url`: the first value, as an http(s) URL (`https://` added to a bare host). */
export function websiteOf(tags: OsmTags): string | undefined {
    const value = firstValue(tags.website ?? tags['contact:website'] ?? tags.url);
    if (value === undefined || /\s/.test(value)) return undefined;
    const url = /^https?:\/\//i.test(value) ? value : /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(value) ? `https://${value}` : undefined;
    if (url === undefined) return undefined;
    try {
        return new URL(url).href;
    } catch {
        return undefined;
    }
}

/** The first of the `;`-separated values of a tag, trimmed. */
function firstValue(value: string | undefined): string | undefined {
    const first = value?.split(';')[0]?.trim();
    return first ? first : undefined;
}

const dietOf = (value: string | undefined): DietOffer | undefined =>
    (DIET_OFFERS as readonly string[]).includes(value?.trim().toLowerCase() ?? '') ? (value!.trim().toLowerCase() as DietOffer) : undefined;

const wheelchairOf = (tags: OsmTags): Poi['wheelchair'] =>
    tags.wheelchair === 'yes' || tags.wheelchair === 'limited' || tags.wheelchair === 'no' ? tags.wheelchair : undefined;

function parkingOf(
    tags: OsmTags
): Pick<Poi, 'parkingType' | 'capacity' | 'fee' | 'operator' | 'disabledSpaces' | 'charge' | 'openingHours' | 'access' | 'parkRide'> {
    const parkingType = tags.parking?.trim().toLowerCase();
    const capacity = wholeNumber(tags.capacity);
    const fee = yesNo(tags.fee);
    const operator = tags.operator?.trim();
    const disabledSpaces = wholeNumber(tags['capacity:disabled']);
    const charge = tags.charge?.trim();
    const openingHours = tags.opening_hours?.trim();
    const access = tags.access?.trim().toLowerCase();
    const parkRide = tags.park_ride !== undefined && tags.park_ride !== 'no';
    return {
        ...(parkingType && { parkingType }),
        ...(disabledSpaces !== undefined && disabledSpaces > 0 && { disabledSpaces }),
        ...(charge && { charge }),
        ...(openingHours && { openingHours }),
        ...(access && { access }),
        ...(parkRide && { parkRide: true }),
        ...(capacity !== undefined && { capacity }),
        ...(fee !== undefined && { fee }),
        ...(operator && { operator }),
    };
}

/** Operator, network, lines and equipment of a bus stop or station, where mapped. */
function stopOf(
    tags: OsmTags
): Pick<Poi, 'operator' | 'network' | 'routeRefs' | 'shelter' | 'bench' | 'lit' | 'departuresBoard' | 'wheelchair'> {
    const operator = tags.operator?.trim();
    const network = [tags['network:short'], tags.network].map((value) => value?.trim()).find((value) => value && !/^https?:/.test(value));
    const routeRefs = (tags.route_ref ?? '')
        .split(';')
        .map((value) => value.trim())
        .filter((value) => value.length > 0);
    const departuresBoard = departuresBoardOf(tags);
    const wheelchair = wheelchairOf(tags);
    const shelter = yesNo(tags.shelter);
    const bench = yesNo(tags.bench);
    const lit = yesNo(tags.lit);
    return {
        ...(operator && { operator }),
        ...(network && { network }),
        ...(routeRefs.length > 0 && { routeRefs }),
        ...(shelter !== undefined && { shelter }),
        ...(bench !== undefined && { bench }),
        ...(lit !== undefined && { lit }),
        ...(departuresBoard && { departuresBoard }),
        ...(wheelchair && { wheelchair }),
    };
}

function departuresBoardOf(tags: OsmTags): Poi['departuresBoard'] {
    if (tags.departures_board === 'realtime' || tags.passenger_information_display === 'yes') return 'realtime';
    if (tags.departures_board === 'timetable' || tags.departures_board === 'yes') return 'timetable';
    if (tags.departures_board === 'no' || tags.departures_board === 'none') return 'none';
    return undefined;
}

const wholeNumber = (value: string | undefined): number | undefined =>
    /^\d+$/.test(value?.trim() ?? '') ? Number(value!.trim()) : undefined;

const yesNo = (value: string | undefined): boolean | undefined => (value === 'yes' ? true : value === 'no' ? false : undefined);

const isPrivate = (tags: OsmTags): boolean => tags.access === 'private' || tags.access === 'no';
