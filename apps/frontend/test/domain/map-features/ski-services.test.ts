import { describe, expect, it } from 'vitest';
import type { Poi } from '@/domain/map-data/poi';
import { buildSkiServices, isSkiService, skiServiceCategory, skiServiceFacts } from '@/domain/map-features/ski-services';
import type { ElevationGrid } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';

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
const color = DEFAULT_RENDERING_STYLE.skiServices.color;

const poi = (overrides: Partial<Poi> = {}): Poi => ({
    id: 'node/1',
    category: 'ski-services',
    kind: 'ski',
    position: { lon: 9.885, lat: 47.3 },
    ...overrides,
});

describe('skiServiceCategory (FR-FEAT-008)', () => {
    it.each([
        ['ski', 'Ski shop'],
        ['ski_rental', 'Ski rental'],
        ['ski_school', 'Ski school'],
    ])('names %s %s', (kind, category) => {
        expect(skiServiceCategory(poi({ kind }))).toBe(category);
    });

    it('takes ski shops, rentals and schools only', () => {
        expect(isSkiService(poi())).toBe(true);
        expect(isSkiService(poi({ kind: 'ski_school' }))).toBe(true);
        expect(isSkiService(poi({ category: 'gastronomy', kind: 'restaurant' }))).toBe(false);
    });
});

describe('skiServiceFacts (FR-FEAT-008)', () => {
    it('lists everything with a value before the elevation', () => {
        expect(
            skiServiceFacts(
                poi({
                    openingHours: 'Mo-Su 08:30-18:00',
                    website: 'https://www.sport-ski.at/',
                    facebook: 'https://www.facebook.com/sportski',
                    phone: '+43 6456 7200',
                    email: 'info@sport-ski.at',
                    address: 'Römerweg 2, 5562 Obertauern',
                    rentals: ['ski', 'ski_boots', 'snow_bike'],
                    sports: ['skiing'],
                    brand: 'Intersport',
                    operator: 'Sport Ski GmbH',
                }),
                1740.4
            )
        ).toEqual([
            { icon: 'time', label: 'Opening hours', value: 'Mo-Su 08:30-18:00' },
            { icon: 'website', label: 'Website', value: 'sport-ski.at', href: 'https://www.sport-ski.at/' },
            { icon: 'website', label: 'Facebook', value: 'facebook.com/sportski', href: 'https://www.facebook.com/sportski' },
            { icon: 'phone', label: 'Phone', value: '+43 6456 7200', href: 'tel:+4364567200' },
            { icon: 'email', label: 'Email', value: 'info@sport-ski.at', href: 'mailto:info@sport-ski.at' },
            { icon: 'address', label: 'Address', value: 'Römerweg 2, 5562 Obertauern' },
            // unknown values with blanks for underscores
            { icon: 'rental', label: 'Rental', value: 'Skis, Ski boots, Snow bike' },
            { icon: 'sports', label: 'Sports', value: 'Skiing' },
            { icon: 'brand', label: 'Brand', value: 'Intersport' },
            { icon: 'operator', label: 'Operator', value: 'Sport Ski GmbH' },
            { icon: 'elevation', label: 'Elevation', value: '1740 m' },
        ]);
    });

    it('calls the sports of a ski school its lessons, each name once', () => {
        expect(skiServiceFacts(poi({ kind: 'ski_school', sports: ['cross_country_skiing', 'nordic_skiing'] }), 1500)[0]).toEqual({
            icon: 'sports',
            label: 'Lessons',
            value: 'Cross-country skiing',
        });
    });

    it('shows only the elevation when nothing more is mapped', () => {
        expect(skiServiceFacts(poi(), 1500)).toEqual([{ icon: 'elevation', label: 'Elevation', value: '1500 m' }]);
    });
});

describe('buildSkiServices (FR-FEAT-008)', () => {
    it('tags repair and wheelchair access', () => {
        const { targets } = buildSkiServices([poi({ repair: false, wheelchair: 'yes' })], [], model, style, cableHeight, color, {
            pins: false,
        });

        expect(targets[0]!.info.tags).toEqual([
            { icon: 'repair', label: 'No repair' },
            { icon: 'wheelchair', label: 'Wheelchair accessible' },
        ]);
    });

    it('makes a target with name and kind and, with pins, a pin by kind in the given colour', () => {
        const { targets, pins } = buildSkiServices(
            [poi({ kind: 'ski_school', name: 'Skischule Krallinger' }), poi({ id: 'node/2', category: 'transport', kind: 'parking' })],
            [],
            model,
            style,
            cableHeight,
            color,
            { pins: true }
        );

        expect(targets).toHaveLength(1);
        expect(targets[0]!.id).toBe('ski-service-node/1');
        expect(targets[0]!.info).toEqual({
            kind: 'ski-service',
            icon: 'ski-school',
            title: 'Skischule Krallinger',
            subtitle: 'Ski school',
            category: 'Ski school',
            colors: [color],
            facts: [{ icon: 'elevation', label: 'Elevation', value: '1500 m' }],
        });
        expect(pins).toEqual([expect.objectContaining({ id: 'ski-service-node/1', kind: 'pin', icon: 'ski-school', color })]);
    });

    it('titles an unnamed one by its kind, without pins when not wanted', () => {
        const { targets, pins } = buildSkiServices([poi({ kind: 'ski_rental' })], [], model, style, cableHeight, color, { pins: false });

        expect(targets[0]!.info).toMatchObject({ title: 'Ski rental', subtitle: '', icon: 'ski-rental' });
        expect(pins).toEqual([]);
    });
});
