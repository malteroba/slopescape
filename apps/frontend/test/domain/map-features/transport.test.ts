import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { Building } from '@/domain/map-data/building';
import type { BusRoute } from '@/domain/map-data/bus-route';
import type { Poi } from '@/domain/map-data/poi';
import type { Road } from '@/domain/map-data/road';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { POI_RADIUS_M } from '@/domain/map-features/poi-targets';
import {
    buildTransport,
    groupBusStops,
    isTransport,
    namesAccommodation,
    routesServing,
    sameStopName,
    stopLines,
    transportCategory,
    withReachableParking,
} from '@/domain/map-features/transport';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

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
const style = {
    buildings: DEFAULT_RENDERING_STYLE.buildings,
    transport: DEFAULT_RENDERING_STYLE.transport,
    cableHeight: DEFAULT_RENDERING_STYLE.lifts.cableHeight,
};
const allPins = { publicTransportPins: true, parkingPins: true };

const poi = (overrides: Partial<Poi> = {}): Poi => ({
    id: 'node/1',
    category: 'transport',
    kind: 'bus_stop',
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

describe('isTransport (FR-FEAT-008)', () => {
    it('takes bus stops, train stations and parking lots, but no fuel stations, street-side parking or other categories', () => {
        expect(isTransport(poi())).toBe(true);
        expect(isTransport(poi({ kind: 'station' }))).toBe(true);
        expect(isTransport(poi({ kind: 'parking' }))).toBe(true);
        expect(isTransport(poi({ kind: 'parking', parkingType: 'surface' }))).toBe(true);
        expect(isTransport(poi({ kind: 'parking', parkingType: 'street_side' }))).toBe(false);
        expect(isTransport(poi({ kind: 'parking', parkingType: 'lane' }))).toBe(false);
        expect(isTransport(poi({ kind: 'fuel' }))).toBe(false);
        expect(isTransport(poi({ category: 'gastronomy', kind: 'restaurant' }))).toBe(false);
    });
});

describe('guest parking (FR-FEAT-008)', () => {
    it.each([
        ['Apt. Alpenrose', true],
        ['Hotel Obertauern', true],
        ['Boutiquehotel Berghaus', true],
        ['Parkplatz Hotel Alpenleben Gäste', true],
        ['AlpenParks Hotel & Apartment Arlberg', true],
        ['Appartements Bergblick', true],
        ['Gästehaus Maria', true],
        ['Pension Edelweiss', true],
        ['Garni Alpina', true],
        ['Chalet Sonnenhang', true],
        ['Residenz Lech', true],
        ['Albergo Stella', true],
        ['Résidence Les Arcs', true],
        ['B&B Wiesenhof', true],
        ['Parkplatz Nasserein', false],
        ['Silvrettaparkplatz West P1', false],
        ['Wanderparkplatz', false],
        ['Gemeinde Warth', false],
        ['Schwarzer Adler', false],
        ['Kapelle', false],
    ])('%s names accommodation: %s', (name, expected) => {
        expect(namesAccommodation(name)).toBe(expected);
    });

    it('shows public parking only; customer parking of a lift or railway counts as public', () => {
        expect(isTransport(poi({ kind: 'parking', access: 'yes' }))).toBe(true);
        expect(isTransport(poi({ kind: 'parking', access: 'permissive' }))).toBe(true);
        expect(isTransport(poi({ kind: 'parking', access: 'customers' }))).toBe(false);
        expect(isTransport(poi({ kind: 'parking', access: 'destination' }))).toBe(false);
        expect(isTransport(poi({ kind: 'parking', access: 'permit' }))).toBe(false);
        expect(isTransport(poi({ kind: 'parking', access: 'customers', operator: 'Bergbahnen Mellau' }))).toBe(true);
        expect(isTransport(poi({ kind: 'parking', access: 'customers', name: 'Bahnhof Langen am Arlberg' }))).toBe(true);
    });

    it('leaves out parking lots named or run by a hotel', () => {
        expect(isTransport(poi({ kind: 'parking', name: 'Apt. Binggl' }))).toBe(false);
        expect(isTransport(poi({ kind: 'parking', name: 'Schwarzer Adler', operator: 'Hotel Schwarzer Adler' }))).toBe(false);
        expect(isTransport(poi({ kind: 'parking', name: 'P2', operator: 'Silvrettaseilbahn AG' }))).toBe(true);
        // a bus stop named after a hotel stays
        expect(isTransport(poi({ name: 'Hotel Post' }))).toBe(true);
    });
});

describe('transportCategory (FR-FEAT-008)', () => {
    it.each([
        [{ kind: 'bus_stop' }, 'Bus stop'],
        [{ kind: 'station' }, 'Train station'],
        [{ kind: 'parking' }, 'Parking'],
        [{ kind: 'parking', parkingType: 'surface' }, 'Parking'],
        [{ kind: 'parking', parkingType: 'underground' }, 'Underground parking'],
        [{ kind: 'parking', parkingType: 'multi-storey' }, 'Parking garage'],
    ])('names %o %s', (overrides, category) => {
        expect(transportCategory(poi(overrides))).toBe(category);
    });
});

describe('groupBusStops (FR-FEAT-008)', () => {
    it('merges stops of one name on both sides of the road into one at their middle', () => {
        const groups = groupBusStops(
            [
                poi({ id: 'node/1', name: 'Damüls Uga-Lift', position: { lon: 9.885, lat: 47.3 } }),
                poi({ id: 'node/2', kind: 'parking', position: { lon: 9.886, lat: 47.3 } }),
                // about 22 m north
                poi({ id: 'node/3', name: 'damüls uga-lift ', position: { lon: 9.885, lat: 47.3002 } }),
            ],
            model.origin
        );

        expect(groups.map(({ poi: stop }) => stop.id)).toEqual(['node/1', 'node/2']);
        expect(groups[0]!.poi.position.lat).toBeCloseTo(47.3001, 6);
        expect(groups[0]!.platforms.map((p) => p.id)).toEqual(['node/1', 'node/3']);
    });

    it('merges the facts of the platforms of one stop', () => {
        const [group] = groupBusStops(
            [
                poi({ id: 'node/1', name: 'Kirche', routeRefs: ['40'], shelter: false, departuresBoard: 'timetable', wheelchair: 'no' }),
                poi({
                    id: 'node/2',
                    name: 'Kirche',
                    position: { lon: 9.885, lat: 47.3002 },
                    routeRefs: ['40', '41'],
                    shelter: true,
                    bench: false,
                    departuresBoard: 'realtime',
                    operator: 'Postbus',
                }),
            ],
            model.origin
        );

        expect(group!.poi).toMatchObject({
            id: 'node/1',
            routeRefs: ['40', '41'],
            shelter: true,
            bench: false,
            departuresBoard: 'realtime',
            wheelchair: 'no',
            operator: 'Postbus',
        });
        expect(group!.poi.lit).toBeUndefined();
    });

    it('keeps stops apart that are far from each other, differently named or unnamed', () => {
        const groups = groupBusStops(
            [
                poi({ id: 'node/1', name: 'Kirche' }),
                // about 1.1 km north
                poi({ id: 'node/2', name: 'Kirche', position: { lon: 9.885, lat: 47.31 } }),
                poi({ id: 'node/3', name: 'Post' }),
                poi({ id: 'node/4' }),
                poi({ id: 'node/5' }),
            ],
            model.origin
        );

        expect(groups.map(({ poi: stop }) => stop.id)).toEqual(['node/1', 'node/2', 'node/3', 'node/4', 'node/5']);
    });
});

describe('buildTransport (FR-FEAT-008)', () => {
    it('makes a target with a circle, name, category and elevation, and a pin by kind', () => {
        const { targets, pins } = buildTransport([poi({ name: 'Damüls Kirche' })], [], model, style, allPins);

        expect(targets).toHaveLength(1);
        expect(targets[0]!.id).toBe('transport-node/1');
        expect(targets[0]!.info).toEqual({
            kind: 'transport',
            icon: 'bus',
            title: 'Damüls Kirche',
            subtitle: 'Bus stop',
            category: 'Bus stop',
            colors: [style.transport.publicTransportColor],
            facts: [{ icon: 'elevation', label: 'Elevation', value: '1500 m' }],
        });
        expect(targets[0]!.pickHalfWidthM).toBe(POI_RADIUS_M);
        expect(pins).toEqual([
            expect.objectContaining({ id: 'transport-node/1', kind: 'pin', icon: 'bus', color: style.transport.publicTransportColor }),
        ]);
    });

    it('shows the lines and equipment of a bus stop', () => {
        const [target] = buildTransport(
            [
                poi({
                    name: 'Damüls Kirche',
                    routeRefs: ['40', '41'],
                    departuresBoard: 'realtime',
                    shelter: true,
                    bench: false,
                    wheelchair: 'limited',
                    operator: 'Landbus Bregenzerwald',
                    network: 'VVV',
                }),
            ],
            [],
            model,
            style,
            allPins
        ).targets;

        expect(target!.info.subtitle).toBe('Bus stop · Lines 40, 41');
        expect(target!.info.facts).toEqual([
            { icon: 'lines', label: 'Lines', value: '40, 41' },
            { icon: 'departures', label: 'Departures', value: 'Live display' },
            { icon: 'operator', label: 'Operator', value: 'Landbus Bregenzerwald' },
            { icon: 'network', label: 'Network', value: 'VVV' },
            { icon: 'elevation', label: 'Elevation', value: '1500 m' },
        ]);
        expect(target!.info.tags).toEqual([
            { icon: 'shelter', label: 'Shelter' },
            { icon: 'bench', label: 'No bench' },
            { icon: 'wheelchair', label: 'Limited wheelchair access' },
        ]);
    });

    it('shows spaces, fee, price, opening hours and park and ride of a parking lot, named by its category if unnamed', () => {
        const [target] = buildTransport(
            [
                poi({
                    kind: 'parking',
                    parkingType: 'underground',
                    capacity: 120,
                    disabledSpaces: 3,
                    fee: true,
                    charge: '2 EUR/hour;13 EUR/day',
                    openingHours: '24/7',
                    parkRide: true,
                }),
            ],
            [],
            model,
            style,
            allPins
        ).targets;

        expect(target!.info).toMatchObject({
            icon: 'parking',
            title: 'Underground parking',
            subtitle: '120 spaces',
            colors: [style.transport.parkingColor],
            facts: [
                { icon: 'spaces', label: 'Spaces', value: '120' },
                { icon: 'wheelchair', label: 'Disabled spaces', value: '3' },
                { icon: 'fee', label: 'Price', value: '2 EUR/hour, 13 EUR/day' },
                { icon: 'time', label: 'Opening hours', value: '24/7' },
                { icon: 'elevation', label: 'Elevation', value: '1500 m' },
            ],
            tags: [
                { icon: 'fee', label: 'Fee' },
                { icon: 'park-ride', label: 'Park & Ride' },
            ],
        });
    });

    it('stands a station on its building', () => {
        const building: Building = { id: 'way/7', category: 'other', shape: { type: 'footprint', ring: rectangle(9.88495, 47.29996) } };
        const [target] = buildTransport([poi({ kind: 'station', name: 'Bezau' })], [building], model, style, allPins).targets;

        expect(target!.info.icon).toBe('train');
        // a shade apart from the bus stops
        expect(new Set(target!.lineColors)).toEqual(new Set([style.transport.stationColor]));
        expect(style.transport.stationColor).not.toBe(style.transport.publicTransportColor);
        expect(target!.pickAreas).toHaveLength(1);
        expect(target!.flagAnchor).toEqual(target!.pickAreas![0]!.anchor);
    });

    it('never stands a bus stop on a building, neither one it lies in nor its own outline', () => {
        const shelter: Building = { id: 'way/7', category: 'other', shape: { type: 'footprint', ring: rectangle(9.88495, 47.29996) } };
        const [inHouse] = buildTransport([poi()], [shelter], model, style, allPins).targets;
        const [own] = buildTransport([poi({ id: 'way/7' })], [shelter], model, style, allPins).targets;

        for (const target of [inHouse!, own!]) {
            expect(target.pickAreas).toBeUndefined();
            expect(target.flagAnchor).toBeUndefined();
            expect(target.growFrom).toBeDefined();
        }
    });

    it('leaves out parking lots in a building that is not their own, except in a lift station', () => {
        const building = (id: string, category: Building['category']): Building => ({
            id,
            category,
            shape: { type: 'footprint', ring: rectangle(9.88495, 47.29996) },
        });
        const parking = poi({ id: 'node/5', kind: 'parking', parkingType: 'underground' });
        const titles = (buildings: Building[], pois: Poi[] = [parking]): string[] =>
            buildTransport(pois, buildings, model, style, allPins).targets.map((target) => target.info.title);

        expect(titles([building('way/7', 'accommodation')])).toEqual([]);
        expect(titles([building('way/7', 'other')])).toEqual([]);
        expect(titles([building('way/7', 'lift-station')])).toEqual(['Underground parking']);
        expect(titles([])).toEqual(['Underground parking']);
        // a parking garage mapped as a building is its own outline
        expect(titles([building('way/8', 'other')], [poi({ id: 'way/8', kind: 'parking', parkingType: 'multi-storey' })])).toEqual([
            'Parking garage',
        ]);
        // a bus stop or station in a building stays
        expect(titles([building('way/7', 'other')], [poi({ kind: 'station', name: 'Bezau' })])).toEqual(['Bezau']);
    });

    it('shows the pins of public transport and parking separately, the targets always', () => {
        const pois = [poi(), poi({ id: 'node/2', kind: 'parking', position: { lon: 9.886, lat: 47.3 } })];

        const busOnly = buildTransport(pois, [], model, style, { publicTransportPins: true, parkingPins: false });
        const parkingOnly = buildTransport(pois, [], model, style, { publicTransportPins: false, parkingPins: true });

        expect(busOnly.pins.map((pin) => pin.icon)).toEqual(['bus']);
        expect(parkingOnly.pins.map((pin) => pin.icon)).toEqual(['parking']);
        expect(busOnly.targets.map((target) => target.pickPins !== undefined)).toEqual([true, false]);
        expect(parkingOnly.targets).toHaveLength(2);
    });

    it('leaves out points outside the terrain and other kinds', () => {
        expect(
            buildTransport([poi({ position: { lon: 10.5, lat: 47.3 } }), poi({ id: 'node/2', kind: 'fuel' })], [], model, style, allPins)
                .targets
        ).toEqual([]);
    });
});

describe('withReachableParking (FR-FEAT-008)', () => {
    // a road along the parallel 47.3 and a lift starting on it at 9.885
    const road: Road = {
        id: 'way/1',
        roadClass: 'service',
        line: [
            { lon: 9.85, lat: 47.3 },
            { lon: 9.89, lat: 47.3 },
        ],
    };
    const lift: SkiFeature = {
        kind: 'lift',
        lines: [
            [
                { lon: 9.885, lat: 47.3 },
                { lon: 9.885, lat: 47.31 },
            ],
        ],
    };
    const parking = (id: string, lon: number, lat: number): Poi => poi({ id, kind: 'parking', position: { lon, lat } });

    it('keeps parking lots by a road near a lift, other points of interest always', () => {
        const pois = [
            parking('near', 9.886, 47.3003), // about 33 m from the road
            parking('track only', 9.886, 47.3009), // about 100 m from the road
            parking('far from lifts', 9.86, 47.3002), // by the road, 1.9 km from the lift
            parking('village', 9.889, 47.29), // 1.1 km from the road and the lift
            poi({ id: 'bus', position: { lon: 9.95, lat: 47.4 } }),
        ];

        expect(withReachableParking(pois, [road], [lift]).map((p) => p.id)).toEqual(['near', 'bus']);
    });

    it('skips the road test without roads and the lift test without lifts', () => {
        const pois = [parking('track only', 9.886, 47.3009), parking('far from lifts', 9.86, 47.3002)];

        expect(withReachableParking(pois, undefined, [lift]).map((p) => p.id)).toEqual(['track only']);
        expect(withReachableParking(pois, [], [lift]).map((p) => p.id)).toEqual(['track only']);
        expect(withReachableParking(pois, [road], undefined).map((p) => p.id)).toEqual(['far from lifts']);
        expect(withReachableParking(pois, [road], []).map((p) => p.id)).toEqual(['far from lifts']);
    });
});

const busRoute = (overrides: Partial<BusRoute> = {}): BusRoute => ({ id: 'relation/1', stops: [], lines: [], ...overrides });

describe('routesServing (FR-FEAT-020)', () => {
    const projection = new LocalProjection({ lon: 9.885, lat: 47.3 });

    it('finds the routes listing a platform or stopping within 30 m of one', () => {
        const listing = busRoute({ id: 'relation/1', stops: [{ id: 'node/1', position: { lon: 9.9, lat: 47.3 } }] });
        // about 15 m east of the platform, on the road
        const near = busRoute({ id: 'relation/2', stops: [{ id: 'node/9', position: { lon: 9.8852, lat: 47.3 } }] });
        // about 75 m away
        const far = busRoute({ id: 'relation/3', stops: [{ id: 'node/8', position: { lon: 9.886, lat: 47.3 } }] });

        expect(routesServing([poi()], [listing, near, far], projection).map((route) => route.id)).toEqual(['relation/1', 'relation/2']);
    });
});

describe('stopLines (FR-FEAT-020)', () => {
    it('joins the directions of a line and orders lines by number', () => {
        const routes = [
            busRoute({ id: 'relation/1', ref: '40', to: 'Bezau' }),
            busRoute({ id: 'relation/2', ref: '40', to: 'Faschina' }),
            busRoute({ id: 'relation/3', ref: '40', to: 'Bezau' }),
            busRoute({ id: 'relation/4', ref: '100' }),
            busRoute({ id: 'relation/5', ref: '9', to: 'Au' }),
            busRoute({ id: 'relation/6', name: 'Skibus Damüls', to: 'Uga' }),
        ];

        expect(stopLines(routes)).toEqual([
            { id: 'line:9', label: 'Line 9', ref: '9', destinations: ['Au'], routeIds: ['relation/5'] },
            {
                id: 'line:40',
                label: 'Line 40',
                ref: '40',
                destinations: ['Bezau', 'Faschina'],
                routeIds: ['relation/1', 'relation/2', 'relation/3'],
            },
            { id: 'line:100', label: 'Line 100', ref: '100', destinations: [], routeIds: ['relation/4'] },
            { id: 'line:Skibus Damüls', label: 'Skibus Damüls', destinations: ['Uga'], routeIds: ['relation/6'] },
        ]);
    });
});

describe('buildTransport with bus routes (FR-FEAT-020)', () => {
    const line = [
        { lon: 9.88, lat: 47.3 },
        { lon: 9.89, lat: 47.3 },
    ];
    const routes = [
        busRoute({
            id: 'relation/1',
            ref: '41',
            to: 'Faschina',
            network: 'VVV',
            stops: [{ id: 'node/1', position: { lon: 9.885, lat: 47.3 } }],
            lines: [line],
        }),
        busRoute({
            id: 'relation/2',
            ref: '40',
            to: 'Bezau',
            network: 'VVV',
            stops: [{ id: 'node/2', position: { lon: 9.8851, lat: 47.3 } }],
            lines: [line],
        }),
        busRoute({
            id: 'relation/3',
            ref: '50',
            to: 'Elsewhere',
            stops: [{ id: 'node/7', position: { lon: 9.9, lat: 47.3 } }],
            lines: [line],
        }),
    ];

    it('lists the lines of the routes serving the stop and lines mapped at it only', () => {
        const [target] = buildTransport(
            [poi({ name: 'Damüls Kirche', routeRefs: ['41', '42'] })],
            [],
            model,
            style,
            allPins,
            routes
        ).targets;

        expect(target!.info.subtitle).toBe('Bus stop · Lines 40, 41, 42');
        expect(target!.info.facts.filter((fact) => fact.icon === 'lines' || fact.icon === 'network')).toEqual([
            { icon: 'lines', label: 'Line 40', value: 'Bezau', busLineId: 'line:40' },
            { icon: 'lines', label: 'Line 41', value: 'Faschina', busLineId: 'line:41' },
            { icon: 'lines', label: 'Other lines', value: '42' },
            { icon: 'network', label: 'Network', value: 'VVV' },
        ]);
    });

    it('carries the ways of each line apart from its highlight, on the terrain (FR-FEAT-020)', () => {
        const [plain] = buildTransport([poi()], [], model, style, allPins).targets;
        const [served] = buildTransport([poi()], [], model, style, allPins, routes).targets;

        expect(served!.lines).toEqual(plain!.lines);
        expect(served!.pickLines).toEqual(plain!.pickLines);
        expect(served!.busLines?.map((line) => [line.id, line.lines.length])).toEqual([
            ['line:40', 1],
            ['line:41', 1],
        ]);
        // lifted above the roads
        const [start] = served!.busLines![0]!.lines[0]!;
        expect(start!.y).toBeCloseTo(terrainHeightAt(model, start!.x, start!.z) + 2);
        expect(plain!.busLines).toBeUndefined();
        expect(served!.busLines![0]!.stops.map((stop) => stop.targetId)).toEqual(['transport-node/1']);
    });

    it('lists the stops of each direction of a line in the route order, each once in a row', () => {
        const stopAt = (id: string, lon: number): BusRoute['stops'][number] => ({ id, position: { lon, lat: 47.3 } });
        const pois = [
            poi({ id: 'node/1', name: 'Uga', position: { lon: 9.88, lat: 47.3 } }),
            poi({ id: 'node/2', name: 'Kirche', position: { lon: 9.885, lat: 47.3 } }),
            poi({ id: 'node/3', name: 'Post', position: { lon: 9.89, lat: 47.3 } }),
        ];
        const line40 = [
            // the platform and, 15 m away, the stop position of Kirche: one stop
            busRoute({
                id: 'relation/1',
                ref: '40',
                from: 'Bezau',
                to: 'Damüls',
                stops: [stopAt('node/3', 9.89), stopAt('node/2', 9.885), stopAt('node/9', 9.8852), stopAt('node/1', 9.88)],
            }),
            busRoute({
                id: 'relation/2',
                ref: '40',
                to: 'Bezau',
                stops: [stopAt('node/1', 9.88), stopAt('node/2', 9.885), stopAt('node/3', 9.89)],
            }),
        ];

        const kirche = buildTransport(pois, [], model, style, allPins, line40).targets.find((t) => t.info.title === 'Kirche')!;

        expect(kirche.info.busLines).toEqual([
            {
                id: 'line:40',
                label: 'Line 40',
                stopTargetId: 'transport-node/2',
                directions: [
                    {
                        from: 'Bezau',
                        to: 'Damüls',
                        stops: [
                            { targetId: 'transport-node/3', title: 'Post' },
                            { targetId: 'transport-node/2', title: 'Kirche' },
                            { targetId: 'transport-node/1', title: 'Uga' },
                        ],
                    },
                    {
                        to: 'Bezau',
                        stops: [
                            { targetId: 'transport-node/1', title: 'Uga' },
                            { targetId: 'transport-node/2', title: 'Kirche' },
                            { targetId: 'transport-node/3', title: 'Post' },
                        ],
                    },
                ],
            },
        ]);
        expect(kirche.busLines![0]!.stops.map((stop) => stop.targetId)).toEqual([
            'transport-node/3',
            'transport-node/2',
            'transport-node/1',
        ]);
    });

    it('gives parking lots no lines', () => {
        const [target] = buildTransport([poi({ kind: 'parking' })], [], model, style, allPins, routes).targets;

        expect(target!.busLines).toBeUndefined();
        expect(target!.info.facts.some((fact) => fact.icon === 'lines')).toBe(false);
    });
});

describe('sameStopName (FR-FEAT-020)', () => {
    it('ignores case, accents and punctuation and accepts the words of one inside the other', () => {
        expect(sameStopName('St. Anton Terminal West', 'St.Anton am Arlberg, Terminal West')).toBe(true);
        expect(sameStopName('Damüls Kirche', 'damuls kirche')).toBe(true);
        expect(sameStopName('Bezau', 'Damüls')).toBe(false);
        expect(sameStopName('Terminal West', 'Terminal Ost')).toBe(false);
    });
});
