import type { Building } from './building';
import type { FactIcon, FeatureFact, FeatureInfo, FeatureTag, FeatureTarget } from './feature-info';
import { wheelchairTag, withTags, yesNoTag } from './feature-tags';
import type { PinIcon } from './labels';
import type { DietOffer, Poi } from './poi';
import { POI_RADIUS_M, type PoiMarker, type PoiTargets, buildPoiTargets } from './poi-targets';
import type { BuildingStyle, HexColor } from './rendering-style';
import type { TerrainModel } from './terrain-model';
import { DEFAULT_UNITS, type UnitSystem, formatElevation } from './units';

/** The pointer hits a restaurant within this distance of its location (plus the pixel tolerance of the picking). */
export const RESTAURANT_RADIUS_M = POI_RADIUS_M;

/** Gastronomy kinds shown as restaurants; wilderness huts serve nothing. */
const RESTAURANT_KINDS: Readonly<Record<string, string>> = {
    alpine_hut: 'Mountain hut',
    restaurant: 'Restaurant',
    fast_food: 'Fast food',
    cafe: 'Café',
    bar: 'Bar',
    pub: 'Pub',
    biergarten: 'Beer garden',
};

/** Kinds whose `cuisine` tells more than the kind; a café or bar stays a café or bar. */
const KINDS_BY_CUISINE = new Set(['restaurant', 'fast_food']);

/** Category names of OSM `cuisine` values; values not listed here are skipped. */
const CUISINES: Readonly<Record<string, string>> = {
    regional: 'Regional cuisine',
    local: 'Regional cuisine',
    traditional: 'Regional cuisine',
    austrian: 'Austrian cuisine',
    german: 'German cuisine',
    swiss: 'Swiss cuisine',
    tyrolean: 'Tyrolean cuisine',
    international: 'International cuisine',
    italian: 'Italian restaurant',
    pizza: 'Pizzeria',
    french: 'French restaurant',
    spanish: 'Spanish restaurant',
    tapas: 'Tapas bar',
    greek: 'Greek restaurant',
    turkish: 'Turkish restaurant',
    asian: 'Asian restaurant',
    chinese: 'Chinese restaurant',
    japanese: 'Japanese restaurant',
    sushi: 'Sushi bar',
    thai: 'Thai restaurant',
    vietnamese: 'Vietnamese restaurant',
    indian: 'Indian restaurant',
    mexican: 'Mexican restaurant',
    american: 'American restaurant',
    burger: 'Burger restaurant',
    kebab: 'Kebab shop',
    steak_house: 'Steakhouse',
    seafood: 'Fish restaurant',
    fish: 'Fish restaurant',
    barbecue: 'Grill',
    grill: 'Grill',
    fondue: 'Fondue restaurant',
    sandwich: 'Sandwich bar',
    vegetarian: 'Vegetarian restaurant',
    vegan: 'Vegan restaurant',
};

/** Whether a point of interest is shown as a restaurant (huts, cafés and bars included). */
export const isRestaurant = (poi: Poi): boolean => poi.category === 'gastronomy' && poi.kind in RESTAURANT_KINDS;

/**
 * What kind of place a restaurant is (FR-FEAT-008), from its OSM tags only: a mountain hut, else its main known
 * cuisine (restaurants and fast food), else its kind; `Restaurant` when nothing more is known.
 */
export function restaurantCategory(poi: Poi): string {
    if (poi.kind === 'alpine_hut') return RESTAURANT_KINDS.alpine_hut!;
    if (KINDS_BY_CUISINE.has(poi.kind)) {
        const cuisine = poi.cuisines?.map((value) => CUISINES[value]).find((name) => name !== undefined);
        if (cuisine !== undefined) return cuisine;
    }
    return RESTAURANT_KINDS[poi.kind] ?? 'Restaurant';
}

const PIN_ICONS: Readonly<Record<string, PinIcon>> = {
    alpine_hut: 'hut',
    cafe: 'cafe',
    bar: 'bar',
    pub: 'bar',
    biergarten: 'bar',
    fast_food: 'fast-food',
};

const restaurantIcon = (poi: Poi): PinIcon => PIN_ICONS[poi.kind] ?? 'restaurant';

/** Restaurant targets and, if wanted, their pins. */
export type Restaurants = PoiTargets;

/**
 * Targets of the restaurants (FR-FEAT-008): each is hit within `RESTAURANT_RADIUS_M` of its location and, if it lies
 * in a house (its own outline, or a building around the point), anywhere on that house (`buildPoiTargets`).
 */
export function buildRestaurantTargets(
    pois: readonly Poi[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle,
    cableHeight: number
): FeatureTarget[] {
    return buildRestaurants(pois, buildings, model, style, cableHeight, { pins: false }).targets;
}

/**
 * The targets of `buildRestaurantTargets` and, with `pins`, a pin per restaurant (an icon by its kind) on the roof
 * centre of its house or at its location; the pin has the target's id and is hit too.
 */
export function buildRestaurants(
    pois: readonly Poi[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: BuildingStyle,
    cableHeight: number,
    options: { pins: boolean; units?: UnitSystem | undefined }
): Restaurants {
    const color = style.colors.hut;
    const markers = pois.filter(isRestaurant).map((poi): PoiMarker => ({
        id: `restaurant-${poi.id}`,
        buildingId: poi.id,
        position: poi.position,
        color,
        icon: restaurantIcon(poi),
        pin: true,
        describe: (elevationM) => restaurantInfo(poi, elevationM, color, options.units),
    }));
    return buildPoiTargets(markers, buildings, model, style, cableHeight, options);
}

/** The tag of a diet, e.g. `Vegan`, `Vegan only`, `Some vegan dishes`. */
function dietTag(diet: 'vegetarian' | 'vegan', offer: DietOffer | undefined): FeatureTag | undefined {
    if (offer === undefined) return undefined;
    const name = diet === 'vegan' ? 'Vegan' : 'Vegetarian';
    const labels: Readonly<Record<DietOffer, string>> = {
        only: `${name} only`,
        yes: name,
        limited: `Some ${diet} dishes`,
        no: `No ${diet} dishes`,
    };
    return { icon: diet, label: labels[offer] };
}

/** The facts of a restaurant's panel (FR-FEAT-008): what OSM tells about it, then its elevation. */
export function restaurantFacts(poi: Poi, elevationM: number, units: UnitSystem = DEFAULT_UNITS): FeatureFact[] {
    const facts: FeatureFact[] = [];
    const add = (icon: FactIcon, label: string, value: string | undefined, href?: string): void => {
        if (value !== undefined) facts.push({ icon, label, value, ...(href !== undefined && { href }) });
    };
    add('time', 'Opening hours', poi.openingHours);
    if (poi.website !== undefined) add('website', 'Website', websiteName(poi.website), poi.website);
    if (poi.phone !== undefined) add('phone', 'Phone', poi.phone, phoneLink(poi.phone));
    add('elevation', 'Elevation', formatElevation(elevationM, units));
    return facts;
}

/** A website as shown: its host without `www.` and its path unless it is the start page, e.g. `uga-alp.at`; no query. */
export function websiteName(url: string): string {
    try {
        const { hostname, pathname } = new URL(url);
        const path = pathname === '/' ? '' : pathname.replace(/\/$/, '');
        return `${hostname.replace(/^www\./, '')}${path}`;
    } catch {
        return url;
    }
}

/** A `tel:` link of a mapped phone number (its digits and a leading `+`), or nothing without digits. */
export function phoneLink(phone: string): string | undefined {
    const digits = phone.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    return /\d/.test(digits) ? `tel:${digits}` : undefined;
}

function restaurantInfo(poi: Poi, elevationM: number, color: HexColor, units: UnitSystem | undefined): FeatureInfo {
    const category = restaurantCategory(poi);
    const facts = restaurantFacts(poi, elevationM, units);
    return {
        kind: 'restaurant',
        icon: restaurantIcon(poi),
        title: poi.name ?? category,
        subtitle: poi.name !== undefined ? category : '',
        category,
        colors: [color],
        facts,
        ...withTags(
            yesNoTag('terrace', poi.outdoorSeating, 'Terrace', 'No terrace'),
            dietTag('vegetarian', poi.vegetarian),
            dietTag('vegan', poi.vegan),
            wheelchairTag(poi)
        ),
    };
}
