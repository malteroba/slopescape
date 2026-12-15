import type { Building } from './building';
import { type BuildingOutline, buildBuildingOutlines } from './building-blocks';
import type { FeatureFact, FeatureInfo, FeatureTarget } from './feature-info';
import type { Point2 } from './feature-layers';
import type { Vec3 } from './geo';
import type { Label, PinIcon } from './labels';
import { LocalProjection } from './local-projection';
import type { Poi } from './poi';
import { distanceToSegment, pointInRing, ringArea } from './polygon-2d';
import type { BuildingStyle, HexColor } from './rendering-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** The pointer hits a restaurant within this distance of its location (plus the pixel tolerance of the picking). */
export const RESTAURANT_RADIUS_M = 15;
/** A restaurant mapped as a point belongs to a building whose footprint is at most this far away. */
const BUILDING_DISTANCE_M = 3;
/** Points of the highlighted circle on the ground. */
const CIRCLE_SEGMENTS = 48;
/** The circle lies this far above the terrain, so that the terrain does not hide it. */
const CIRCLE_LIFT_M = 1.5;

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

/** Radius of a pin on the screen at full size, in CSS pixels (`.pin` in `style.css`); the pointer hits it inside. */
export const PIN_RADIUS_PX = 12;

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
export interface Restaurants {
    targets: FeatureTarget[];
    pins: Label[];
}

/**
 * Targets of the restaurants (FR-FEAT-008): each is hit within `RESTAURANT_RADIUS_M` of its location and, if it lies
 * in a house (its own outline, or a building around the point), anywhere on that house. The highlight is the circle
 * on the ground, or only the outline of the house where there is one.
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
    options: { pins: boolean }
): Restaurants {
    const projection = new LocalProjection(model.origin);
    const color = style.colors.hut;
    const restaurants = pois.filter(isRestaurant);
    if (restaurants.length === 0) return { targets: [], pins: [] };
    const outlines = buildBuildingOutlines(
        buildings.filter((building) => building.shape.type === 'footprint'),
        model,
        style,
        cableHeight
    );
    const byId = new Map(outlines.map((outline) => [outline.id, outline]));
    const targets: FeatureTarget[] = [];
    const pins: Label[] = [];
    for (const poi of restaurants) {
        const { x, z } = projection.toLocal(poi.position, 0);
        if (!insideBounds({ x, z }, model)) continue;
        const ground = { x, y: terrainHeightAt(model, x, z), z };
        const house = byId.get(poi.id) ?? houseAround({ x, z }, outlines);
        // the flag stands on the roof, also when the circle is hit
        const roof = house && { x: house.center.x, y: house.top, z: house.center.z };
        // highlighted: the house if there is one, else the circle
        const lines = house ? house.edges : [groundCircle({ x, z }, RESTAURANT_RADIUS_M, model)];
        const id = `restaurant-${poi.id}`;
        const info = restaurantInfo(poi, ground.y / model.verticalExaggeration, color);
        const pin = roof ?? ground;
        targets.push({
            id,
            info,
            lines,
            lineColors: lines.map(() => color),
            // points with a band: the circle around the location, and the pin (on the roof) with its radius
            pickLines: options.pins
                ? [
                      [ground, ground],
                      [pin, pin],
                  ]
                : [[ground, ground]],
            pickHalfWidthM: RESTAURANT_RADIUS_M,
            ...(options.pins && { pickExtraPx: PIN_RADIUS_PX }),
            ...(roof && { pickAreas: [{ corners: house!.corners, anchor: roof }], flagAnchor: roof }),
        });
        if (options.pins) {
            pins.push({ id, kind: 'pin', icon: restaurantIcon(poi), color, position: pin, title: info.title, priority: 0 });
        }
    }
    return { targets, pins };
}

function restaurantInfo(poi: Poi, elevationM: number, color: HexColor): FeatureInfo {
    const category = restaurantCategory(poi);
    const facts: FeatureFact[] = [{ icon: 'elevation', label: 'Elevation', value: `${Math.round(elevationM)} m` }];
    return {
        kind: 'restaurant',
        icon: restaurantIcon(poi),
        title: poi.name ?? category,
        subtitle: poi.name !== undefined ? category : '',
        category,
        colors: [color],
        facts,
    };
}

/** The smallest building whose footprint lies within `BUILDING_DISTANCE_M` of the point. */
function houseAround(p: Point2, outlines: readonly BuildingOutline[]): BuildingOutline | undefined {
    let best: { outline: BuildingOutline; area: number } | undefined;
    for (const outline of outlines) {
        if (distanceToFootprint(p, outline.footprint) > BUILDING_DISTANCE_M) continue;
        const area = ringArea(outline.footprint);
        if (!best || area < best.area) best = { outline, area };
    }
    return best?.outline;
}

function groundCircle(center: Point2, radius: number, model: TerrainModel): Vec3[] {
    return Array.from({ length: CIRCLE_SEGMENTS + 1 }, (_, i) => {
        const angle = (i / CIRCLE_SEGMENTS) * 2 * Math.PI;
        const x = center.x + radius * Math.cos(angle);
        const z = center.z + radius * Math.sin(angle);
        return { x, y: terrainHeightAt(model, x, z) + CIRCLE_LIFT_M, z };
    });
}

/** Distance from a point to a footprint on the x/z plane, 0 inside it. */
function distanceToFootprint(p: Point2, ring: readonly Point2[]): number {
    if (pointInRing(p, ring)) return 0;
    return Math.min(...ring.map((a, i) => distanceToSegment(p, a, ring[(i + 1) % ring.length]!)));
}

function insideBounds(p: Point2, model: TerrainModel): boolean {
    const { min, max } = model.bounds;
    return p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z;
}
