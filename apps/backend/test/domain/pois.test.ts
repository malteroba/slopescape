import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { OsmElement } from '@/domain/osm-element';
import { POIS_LAYER, type Poi } from '@/domain/pois';

const BOX = BoundingBox.create(9.87, 47.27, 9.89, 47.29);
const build = (elements: OsmElement[]): Poi[] => POIS_LAYER.toFeatures(elements, BOX);
const node = (id: number, tags: Record<string, string>, position: [number, number] = [9.88, 47.28]): OsmElement => ({
    type: 'node',
    id,
    tags,
    position,
});

describe('POIS_LAYER (FR-FEAT-017)', () => {
    it('selects nodes and ways of every category', () => {
        expect(POIS_LAYER.id).toBe('pois');
        expect(POIS_LAYER.selectors).toContainEqual({ types: ['node', 'way'], key: 'amenity', value: 'restaurant' });
        expect(POIS_LAYER.selectors).toContainEqual({ types: ['node', 'way'], key: 'shop', value: 'ski' });
        expect(POIS_LAYER.selectors).toContainEqual({ types: ['node', 'way'], key: 'amenity', value: 'parking' });
        expect(POIS_LAYER.selectors).toContainEqual({ types: ['node', 'way'], key: 'emergency', value: 'mountain_rescue' });
    });

    it('keeps category, kind and name', () => {
        expect(
            build([
                node(1, { amenity: 'restaurant', name: 'Uga Alp' }),
                node(2, { tourism: 'alpine_hut' }),
                node(3, { amenity: 'ski_school' }),
                node(4, { highway: 'bus_stop' }),
                node(5, { emergency: 'defibrillator' }),
            ])
        ).toEqual([
            { id: 'node/1', category: 'gastronomy', kind: 'restaurant', position: [9.88, 47.28], name: 'Uga Alp' },
            { id: 'node/2', category: 'gastronomy', kind: 'alpine_hut', position: [9.88, 47.28] },
            { id: 'node/3', category: 'ski-services', kind: 'ski_school', position: [9.88, 47.28] },
            { id: 'node/4', category: 'transport', kind: 'bus_stop', position: [9.88, 47.28] },
            { id: 'node/5', category: 'safety', kind: 'defibrillator', position: [9.88, 47.28] },
        ]);
    });

    it('keeps the cuisines of gastronomy, main one first (FR-FEAT-008)', () => {
        expect(
            build([node(1, { amenity: 'restaurant', cuisine: 'Italian; pizza;' }), node(2, { amenity: 'parking', cuisine: 'regional' })])
        ).toEqual([
            { id: 'node/1', category: 'gastronomy', kind: 'restaurant', position: [9.88, 47.28], cuisines: ['italian', 'pizza'] },
            { id: 'node/2', category: 'transport', kind: 'parking', position: [9.88, 47.28] },
        ]);
    });

    it('keeps type, capacity, fee and operator of parking lots (FR-FEAT-008)', () => {
        expect(
            build([
                node(1, { amenity: 'parking', parking: 'Underground', capacity: '120', fee: 'yes', operator: ' Hotel Post ' }),
                node(2, { amenity: 'parking', capacity: 'approx. 50', fee: 'unknown' }),
                node(3, { highway: 'bus_stop', capacity: '20', fee: 'no' }),
            ])
        ).toEqual([
            {
                id: 'node/1',
                category: 'transport',
                kind: 'parking',
                position: [9.88, 47.28],
                parkingType: 'underground',
                capacity: 120,
                fee: true,
                operator: 'Hotel Post',
            },
            { id: 'node/2', category: 'transport', kind: 'parking', position: [9.88, 47.28] },
            { id: 'node/3', category: 'transport', kind: 'bus_stop', position: [9.88, 47.28] },
        ]);
    });

    it('keeps access, disabled spaces, charge, opening hours and park and ride of parking lots', () => {
        expect(
            build([
                node(1, {
                    'amenity': 'parking',
                    'access': 'Customers',
                    'capacity:disabled': '3',
                    'charge': '2 EUR/hour; 13 EUR/day',
                    'opening_hours': '24/7',
                    'park_ride': 'bus',
                }),
                node(2, { 'amenity': 'parking', 'capacity:disabled': '0', 'park_ride': 'no' }),
            ])
        ).toEqual([
            {
                id: 'node/1',
                category: 'transport',
                kind: 'parking',
                position: [9.88, 47.28],
                access: 'customers',
                disabledSpaces: 3,
                charge: '2 EUR/hour; 13 EUR/day',
                openingHours: '24/7',
                parkRide: true,
            },
            { id: 'node/2', category: 'transport', kind: 'parking', position: [9.88, 47.28] },
        ]);
    });

    it('keeps operator, network, lines and equipment of bus stops and stations (FR-FEAT-008)', () => {
        expect(
            build([
                node(1, {
                    'highway': 'bus_stop',
                    'operator': 'Österreichische Postbus AG',
                    'network': 'Verkehrsverbund Tirol',
                    'network:short': 'VVT',
                    'route_ref': '4210; 4212',
                    'shelter': 'yes',
                    'bench': 'no',
                    'lit': 'unknown',
                    'departures_board': 'timetable',
                    'wheelchair': 'limited',
                }),
                node(2, { railway: 'station', network: 'https://www.vmobil.at', passenger_information_display: 'yes' }),
            ])
        ).toEqual([
            {
                id: 'node/1',
                category: 'transport',
                kind: 'bus_stop',
                position: [9.88, 47.28],
                operator: 'Österreichische Postbus AG',
                network: 'VVT',
                routeRefs: ['4210', '4212'],
                shelter: true,
                bench: false,
                departuresBoard: 'timetable',
                wheelchair: 'limited',
            },
            { id: 'node/2', category: 'transport', kind: 'station', position: [9.88, 47.28], departuresBoard: 'realtime' },
        ]);
    });

    it('takes an alpine hut serving food as a hut', () => {
        expect(build([node(1, { amenity: 'restaurant', tourism: 'alpine_hut' })])).toEqual([
            { id: 'node/1', category: 'gastronomy', kind: 'alpine_hut', position: [9.88, 47.28] },
        ]);
    });

    it('places an area at the centre of its extent', () => {
        const parking: OsmElement = {
            type: 'way',
            id: 1,
            tags: { amenity: 'parking' },
            geometry: [
                [9.88, 47.28],
                [9.882, 47.28],
                [9.882, 47.282],
                [9.88, 47.28],
            ],
        };

        expect(build([parking])).toEqual([{ id: 'way/1', category: 'transport', kind: 'parking', position: [9.881, 47.281] }]);
    });

    it('drops private POIs, other tags and POIs outside the box', () => {
        const pois = build([
            node(1, { amenity: 'parking', access: 'private' }),
            node(2, { tourism: 'hotel' }),
            node(3, { amenity: 'restaurant' }, [9.9, 47.28]),
        ]);

        expect(pois).toEqual([]);
    });
});
