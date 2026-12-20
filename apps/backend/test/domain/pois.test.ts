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

    it('keeps opening hours, website, phone, terrace, wheelchair and diets of gastronomy (FR-FEAT-008)', () => {
        expect(
            build([
                node(1, {
                    'amenity': 'restaurant',
                    'opening_hours': ' Mo-Su 09:00-17:00 ',
                    'website': 'https://www.uga-alp.at/;https://other.example',
                    'phone': '+43 5510 123; +43 664 456',
                    'outdoor_seating': 'yes',
                    'wheelchair': 'limited',
                    'diet:vegetarian': 'Yes',
                    'diet:vegan': 'only',
                }),
                node(2, { 'amenity': 'cafe', 'contact:website': 'www.cafe.at', 'contact:phone': '+43 1', 'outdoor_seating': 'no' }),
                node(3, { 'tourism': 'alpine_hut', 'url': 'http://hut.example/page', 'diet:vegetarian': 'sometimes' }),
                node(4, { amenity: 'bar', website: 'not a url' }),
                node(5, { amenity: 'parking', website: 'https://parking.example', phone: '+43 2' }),
            ])
        ).toEqual([
            {
                id: 'node/1',
                category: 'gastronomy',
                kind: 'restaurant',
                position: [9.88, 47.28],
                openingHours: 'Mo-Su 09:00-17:00',
                website: 'https://www.uga-alp.at/',
                phone: '+43 5510 123',
                outdoorSeating: true,
                wheelchair: 'limited',
                vegetarian: 'yes',
                vegan: 'only',
            },
            {
                id: 'node/2',
                category: 'gastronomy',
                kind: 'cafe',
                position: [9.88, 47.28],
                website: 'https://www.cafe.at/',
                phone: '+43 1',
                outdoorSeating: false,
            },
            { id: 'node/3', category: 'gastronomy', kind: 'alpine_hut', position: [9.88, 47.28], website: 'http://hut.example/page' },
            { id: 'node/4', category: 'gastronomy', kind: 'bar', position: [9.88, 47.28] },
            { id: 'node/5', category: 'transport', kind: 'parking', position: [9.88, 47.28] },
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

    it('keeps contact, place and specialities of medical places (FR-FEAT-008)', () => {
        expect(
            build([
                node(1, {
                    'emergency': 'defibrillator',
                    'defibrillator:location': ' Neben der Kassa ',
                    'indoor': 'yes',
                    'opening_hours': '24/7',
                    'operator': 'Bergbahnen',
                }),
                node(2, { 'amenity': 'doctors', 'healthcare:speciality': 'General; orthopaedics', 'phone': '+43 1', 'addr:city': 'Lech' }),
            ])
        ).toEqual([
            {
                id: 'node/1',
                category: 'safety',
                kind: 'defibrillator',
                position: [9.88, 47.28],
                locationNote: 'Neben der Kassa',
                indoor: true,
                openingHours: '24/7',
                operator: 'Bergbahnen',
            },
            {
                id: 'node/2',
                category: 'safety',
                kind: 'doctors',
                position: [9.88, 47.28],
                specialities: ['general', 'orthopaedics'],
                phone: '+43 1',
                address: 'Lech',
            },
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

    it('keeps contact, address, brand, operator, rentals, repair and sports of ski services (FR-FEAT-008)', () => {
        expect(
            build([
                node(1, {
                    'shop': 'ski',
                    'opening_hours': 'Mo-Su 08:30-18:00',
                    'contact:website': 'www.sport-ski.at',
                    'contact:phone': '+43 6456 7200',
                    'contact:email': 'info@sport-ski.at; office@sport-ski.at',
                    'contact:facebook': 'https://www.facebook.com/sportski',
                    'addr:street': 'Römerweg',
                    'addr:housenumber': '2',
                    'addr:postcode': '5562',
                    'addr:city': 'Obertauern',
                    'operator': 'Sport Ski GmbH',
                    'brand': 'Intersport',
                    'rental': 'Ski; snowboard;no',
                    'ski:repair': 'yes',
                    'wheelchair': 'no',
                }),
                node(2, {
                    'amenity': 'ski_school',
                    'sport': 'skiing;Snowboard',
                    'facebook': 'skischule.obertauern',
                    'addr:place': 'Gamsleiten',
                }),
                node(3, { 'amenity': 'restaurant', 'contact:email': 'hut@example.com', 'brand': 'X', 'rental': 'ski' }),
            ])
        ).toEqual([
            {
                id: 'node/1',
                category: 'ski-services',
                kind: 'ski',
                position: [9.88, 47.28],
                openingHours: 'Mo-Su 08:30-18:00',
                website: 'https://www.sport-ski.at/',
                phone: '+43 6456 7200',
                email: 'info@sport-ski.at',
                facebook: 'https://www.facebook.com/sportski',
                address: 'Römerweg 2, 5562 Obertauern',
                operator: 'Sport Ski GmbH',
                brand: 'Intersport',
                rentals: ['ski', 'snowboard'],
                repair: true,
                wheelchair: 'no',
            },
            {
                id: 'node/2',
                category: 'ski-services',
                kind: 'ski_school',
                position: [9.88, 47.28],
                facebook: 'https://www.facebook.com/skischule.obertauern',
                address: 'Gamsleiten',
                sports: ['skiing', 'snowboard'],
            },
            { id: 'node/3', category: 'gastronomy', kind: 'restaurant', position: [9.88, 47.28] },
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
