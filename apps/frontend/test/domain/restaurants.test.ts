import { describe, expect, it } from 'vitest';
import type { Building } from '@/domain/building';
import type { ElevationGrid, GeoPoint } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import type { Poi } from '@/domain/poi';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import {
    RESTAURANT_RADIUS_M,
    buildRestaurantTargets,
    buildRestaurants,
    isRestaurant,
    phoneLink,
    restaurantCategory,
    restaurantFacts,
    websiteName,
} from '@/domain/restaurants';
import { buildTerrainModel } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const grid: ElevationGrid = {
    bbox,
    width: 3,
    height: 3,
    values: new Float32Array(9).fill(1500),
    minElevation: 1500,
    maxElevation: 1500,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const style = DEFAULT_RENDERING_STYLE.buildings;
const cableHeight = DEFAULT_RENDERING_STYLE.lifts.cableHeight;

const poi = (overrides: Partial<Poi> = {}): Poi => ({
    id: 'node/1',
    category: 'gastronomy',
    kind: 'restaurant',
    position: { lon: 9.885, lat: 47.3 },
    ...overrides,
});

/** Closed ring of a roughly 20 m × 10 m footprint with its south-west corner at the point. */
const rectangle = (lon: number, lat: number): GeoPoint[] => [
    { lon, lat },
    { lon: lon + 0.00026, lat },
    { lon: lon + 0.00026, lat: lat + 0.00009 },
    { lon, lat: lat + 0.00009 },
    { lon, lat },
];
const house = (id: string, lon = 9.88495, lat = 47.29996): Building => ({
    id,
    category: 'hut',
    shape: { type: 'footprint', ring: rectangle(lon, lat) },
});

describe('restaurantCategory (FR-FEAT-008)', () => {
    it.each([
        [{ kind: 'alpine_hut', cuisines: ['italian'] }, 'Mountain hut'],
        [{ kind: 'restaurant', cuisines: ['italian', 'pizza'] }, 'Italian restaurant'],
        [{ kind: 'restaurant', cuisines: ['regional'] }, 'Regional cuisine'],
        [{ kind: 'restaurant', cuisines: ['pizza', 'regional'] }, 'Pizzeria'],
        // unknown values are skipped
        [{ kind: 'restaurant', cuisines: ['jause', 'burger'] }, 'Burger restaurant'],
        [{ kind: 'restaurant', cuisines: ['jause'] }, 'Restaurant'],
        [{ kind: 'restaurant' }, 'Restaurant'],
        [{ kind: 'fast_food', cuisines: ['kebab'] }, 'Kebab shop'],
        [{ kind: 'fast_food' }, 'Fast food'],
        // a café stays a café
        [{ kind: 'cafe', cuisines: ['coffee_shop', 'italian'] }, 'Café'],
        [{ kind: 'bar' }, 'Bar'],
        [{ kind: 'pub' }, 'Pub'],
        [{ kind: 'biergarten' }, 'Beer garden'],
    ])('names %o %s', (overrides, category) => {
        expect(restaurantCategory(poi(overrides))).toBe(category);
    });

    it('takes gastronomy but wilderness huts and other categories', () => {
        expect(isRestaurant(poi())).toBe(true);
        expect(isRestaurant(poi({ kind: 'alpine_hut' }))).toBe(true);
        expect(isRestaurant(poi({ kind: 'wilderness_hut' }))).toBe(false);
        expect(isRestaurant(poi({ category: 'transport', kind: 'parking' }))).toBe(false);
    });
});

describe('restaurantFacts (FR-FEAT-008)', () => {
    it('lists opening hours, website and phone before the elevation', () => {
        expect(
            restaurantFacts(
                poi({
                    openingHours: 'Mo-Su 09:00-17:00',
                    website: 'https://www.uga-alp.at/',
                    phone: '+43 (0)5510 123',
                }),
                1500.4
            )
        ).toEqual([
            { icon: 'time', label: 'Opening hours', value: 'Mo-Su 09:00-17:00' },
            { icon: 'website', label: 'Website', value: 'uga-alp.at', href: 'https://www.uga-alp.at/' },
            { icon: 'phone', label: 'Phone', value: '+43 (0)5510 123', href: 'tel:+4305510123' },
            { icon: 'elevation', label: 'Elevation', value: '1500 m' },
        ]);
    });

    it('shows only the elevation when nothing more is mapped', () => {
        expect(restaurantFacts(poi(), 1500)).toEqual([{ icon: 'elevation', label: 'Elevation', value: '1500 m' }]);
    });

    it.each([
        ['https://www.uga-alp.at/', 'uga-alp.at'],
        ['http://hut.example/winter/', 'hut.example/winter'],
        ['https://example.at/?lang=de', 'example.at'],
    ])('names the website %s as %s', (url, name) => {
        expect(websiteName(url)).toBe(name);
    });

    it('links a phone number by its digits, not one without digits', () => {
        expect(phoneLink('+43 5510 123-4')).toBe('tel:+4355101234');
        expect(phoneLink('ask at the bar')).toBeUndefined();
    });
});

describe('buildRestaurantTargets (FR-FEAT-008)', () => {
    it('tags terrace, diets and wheelchair access, missing ones too', () => {
        const tagsOf = (extra: Partial<Poi>): string[] | undefined =>
            buildRestaurantTargets([poi(extra)], [], model, style, cableHeight)[0]!.info.tags?.map((tag) => tag.label);

        expect(tagsOf({ outdoorSeating: true, vegetarian: 'yes', vegan: 'limited', wheelchair: 'no' })).toEqual([
            'Terrace',
            'Vegetarian',
            'Some vegan dishes',
            'No wheelchair access',
        ]);
        expect(tagsOf({ outdoorSeating: false, vegan: 'only' })).toEqual(['No terrace', 'Vegan only']);
        expect(tagsOf({})).toBeUndefined();
    });

    it('makes a circle around the location with name, category and elevation', () => {
        const [target, ...others] = buildRestaurantTargets(
            [poi({ name: 'Uga Alp', cuisines: ['regional'] }), poi({ id: 'node/2', category: 'transport', kind: 'parking' })],
            [],
            model,
            style,
            cableHeight
        );

        expect(others).toEqual([]);
        expect(target!.info).toEqual({
            kind: 'restaurant',
            icon: 'restaurant',
            title: 'Uga Alp',
            subtitle: 'Regional cuisine',
            category: 'Regional cuisine',
            colors: [style.colors.hut],
            facts: [{ icon: 'elevation', label: 'Elevation', value: '1500 m' }],
        });
        expect(target!.pickHalfWidthM).toBe(RESTAURANT_RADIUS_M);
        expect(target!.pickLines).toHaveLength(1);
        expect(target!.pickLines[0]![0]).toEqual(target!.pickLines[0]![1]);
        expect(target!.pickAreas).toBeUndefined();
        // the highlighted circle on the ground
        const [circle] = target!.lines;
        const center = target!.pickLines[0]![0]!;
        for (const p of circle!) expect(Math.hypot(p.x - center.x, p.z - center.z)).toBeCloseTo(RESTAURANT_RADIUS_M, 6);
        // the ring grows from its centre, at the ring's height
        expect(target!.growFrom).toEqual({ ...center, y: circle![0]!.y });
    });

    it('names an unnamed restaurant by its category', () => {
        const [target] = buildRestaurantTargets([poi({ kind: 'cafe' })], [], model, style, cableHeight);

        expect(target!.info).toMatchObject({ title: 'Café', subtitle: '', category: 'Café' });
    });

    it('adds the house the restaurant point lies in: only its outline is highlighted, it is hit anywhere', () => {
        const [target] = buildRestaurantTargets([poi()], [house('way/7'), house('way/8', 9.886)], model, style, cableHeight);

        expect(target!.lines).toHaveLength(5); // roof ring and 4 corner edges, no circle
        expect(target!.pickAreas).toHaveLength(1);
        expect(target!.pickAreas![0]!.corners).toHaveLength(8);
        expect(target!.pickAreas![0]!.anchor.y).toBeGreaterThan(1500);
        // the flag stands on the roof, also when the circle is hit
        expect(target!.flagAnchor).toEqual(target!.pickAreas![0]!.anchor);
        // a house outline does not grow
        expect(target!.growFrom).toBeUndefined();
    });

    it('takes the outline of a restaurant mapped as a building by its id, even if its centre lies outside', () => {
        const [target] = buildRestaurantTargets(
            [poi({ id: 'way/9', position: { lon: 9.8851, lat: 47.3 } })],
            [house('way/9', 9.89)],
            model,
            style,
            cableHeight
        );

        expect(target!.pickAreas).toHaveLength(1);
    });

    it('leaves out restaurants outside the terrain', () => {
        expect(buildRestaurantTargets([poi({ position: { lon: 10.5, lat: 47.3 } })], [], model, style, cableHeight)).toEqual([]);
    });

    it('adds a pin on the roof or at the location, with an icon by kind, hit as well', () => {
        const { targets, pins } = buildRestaurants(
            [poi({ name: 'Uga Alp' }), poi({ id: 'node/2', kind: 'alpine_hut', position: { lon: 9.9, lat: 47.3 } })],
            [house('way/7')],
            model,
            style,
            cableHeight,
            { pins: true }
        );

        expect(pins.map(({ id, kind, icon, title, color }) => ({ id, kind, icon, title, color }))).toEqual([
            { id: 'restaurant-node/1', kind: 'pin', icon: 'restaurant', title: 'Uga Alp', color: style.colors.hut },
            { id: 'restaurant-node/2', kind: 'pin', icon: 'hut', title: 'Mountain hut', color: style.colors.hut },
        ]);
        // on the roof of the house, at the location without one
        expect(pins[0]!.position).toEqual(targets[0]!.flagAnchor);
        expect(pins[1]!.position).toEqual(targets[1]!.pickLines[0]![0]);
        expect(targets[0]!.pickPins).toEqual([{ position: pins[0]!.position }]);
    });

    it('adds no pins when they are hidden', () => {
        const { targets, pins } = buildRestaurants([poi()], [], model, style, cableHeight, { pins: false });

        expect(pins).toEqual([]);
        expect(targets[0]!.pickPins).toBeUndefined();
    });
});
