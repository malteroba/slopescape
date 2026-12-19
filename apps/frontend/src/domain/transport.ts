import type { Building, BuildingCategory } from './building';
import type { BusRoute } from './bus-route';
import type { BusLineDirection, BusLineInfo, FactIcon, FeatureFact, FeatureInfo, FeatureTarget } from './feature-info';
import { clipToBounds, densify, project, sampleSpacing } from './feature-layers';
import type { GeoPoint, Vec3 } from './geo';
import type { PinIcon } from './labels';
import { LocalProjection } from './local-projection';
import type { Poi } from './poi';
import { type PoiMarker, type PoiTargets, buildPoiTargets } from './poi-targets';
import { distanceToSegment } from './polygon-2d';
import type { BuildingStyle, HexColor, TransportStyle } from './rendering-style';
import type { Road } from './road';
import type { SkiFeature } from './ski-feature';
import { type TerrainModel, terrainHeightAt } from './terrain-model';
import { DEFAULT_UNITS, type UnitSystem, formatElevation } from './units';

/** Transport kinds shown on the map (FR-FEAT-008); fuel stations are left out. */
const TRANSPORT_KINDS = ['bus_stop', 'station', 'parking'] as const;
type TransportKind = (typeof TRANSPORT_KINDS)[number];

/** Parking along a road (OSM `parking`): many small strips, not a place to head for. */
const STREET_PARKING: ReadonlySet<string> = new Set(['street_side', 'lane', 'on_kerb', 'half_on_kerb', 'shoulder']);

/**
 * Bus stops of the same name within this distance are one stop: OSM maps a stop once per direction, on either side of
 * the road (Damüls: 10 to 40 m apart), sometimes a few platforms at a turning loop.
 */
export const BUS_STOP_MERGE_DISTANCE_M = 80;

const PARKING_TYPES: Readonly<Record<string, string>> = {
    'underground': 'Underground parking',
    'multi-storey': 'Parking garage',
    'rooftop': 'Rooftop parking',
};

const ICONS: Readonly<Record<TransportKind, PinIcon>> = { bus_stop: 'bus', station: 'train', parking: 'parking' };

/**
 * Words naming accommodation, in the languages of the Alps and English: a parking lot named or run by such a place belongs
 * to its guests (`Apt. Alpenrose`, `Parkplatz Hotel Alpenleben Gäste`, operator `Hotel Post`). Matched at the start of a
 * word; `hotel` anywhere in a word (`Boutiquehotel`, `Sporthotel`).
 */
const ACCOMMODATION_WORDS = [
    'apt',
    'apart', // apartment, apartments, aparthotel
    'appart', // appartement, appartamento
    'pension',
    'garni',
    'gästehaus',
    'gaestehaus',
    'ferienwohnung',
    'ferienhaus',
    'chalet',
    'residenz',
    'residence',
    'résidence',
    'residenza',
    'hostel',
    'lodge',
    'albergo',
    'auberge',
    'gîte',
    'guesthouse',
    'b&b',
];
const ACCOMMODATION_ANYWHERE = ['hotel', 'hôtel'];

/** Whether a name (of a parking lot or its operator) names accommodation (`ACCOMMODATION_WORDS`). */
export function namesAccommodation(name: string): boolean {
    const words = name.toLowerCase().split(/[^\p{L}&]+/u);
    return words.some(
        (word) => ACCOMMODATION_ANYWHERE.some((part) => word.includes(part)) || ACCOMMODATION_WORDS.some((start) => word.startsWith(start))
    );
}

/** OSM `access` of a parking lot open to everyone; none mapped counts as public. */
const PUBLIC_ACCESS: ReadonlySet<string> = new Set(['yes', 'public', 'permissive']);

/**
 * Words naming a lift or railway company or station (`Bergbahnen Mellau`, `Bahnhof Langen`, `ÖBB`): their customers are the
 * skiers and passengers, so their customer parking counts as public.
 */
const TRANSPORT_OPERATOR = /bahn|lift|öbb|railway|funivi|seilbahn|télé|remontées/i;

/** Whether everyone may park: no access restriction, or customer parking of a lift or railway (`TRANSPORT_OPERATOR`). */
function isPublicParking(poi: Poi): boolean {
    if (poi.access === undefined || PUBLIC_ACCESS.has(poi.access)) return true;
    return poi.access === 'customers' && [poi.operator, poi.name].some((text) => text !== undefined && TRANSPORT_OPERATOR.test(text));
}

/** A parking lot for the guests of a hotel or apartment, by its name or operator. */
const isGuestParking = (poi: Poi): boolean =>
    (poi.name !== undefined && namesAccommodation(poi.name)) || (poi.operator !== undefined && namesAccommodation(poi.operator));

/**
 * Whether a point of interest is shown as transport: bus stops, train stations and public parking lots off the road
 * that do not belong to a hotel or apartment.
 */
export function isTransport(poi: Poi): boolean {
    if (poi.category !== 'transport' || !(TRANSPORT_KINDS as readonly string[]).includes(poi.kind)) return false;
    if (poi.kind !== 'parking') return true;
    return (poi.parkingType === undefined || !STREET_PARKING.has(poi.parkingType)) && isPublicParking(poi) && !isGuestParking(poi);
}

/** Whether a transport kind is public transport (bus, train) or parking; they are shown and hidden separately. */
export const isPublicTransport = (poi: Poi): boolean => poi.kind === 'bus_stop' || poi.kind === 'station';

/** What kind of transport a point of interest is (FR-FEAT-008), e.g. `Bus stop`, `Underground parking`. */
export function transportCategory(poi: Poi): string {
    switch (poi.kind) {
        case 'bus_stop':
            return 'Bus stop';
        case 'station':
            return 'Train station';
        default:
            return PARKING_TYPES[poi.parkingType ?? ''] ?? 'Parking';
    }
}

/** A stop as shown: merged from the platforms of one name (`groupBusStops`), or a single point of interest. */
export interface StopGroup {
    poi: Poi;
    /** The points of interest it was merged from (the stop itself if it was not merged). */
    platforms: Poi[];
}

/**
 * Bus stops of the same name within `BUS_STOP_MERGE_DISTANCE_M` of each other as one stop at their mean position (the
 * id of the first); unnamed stops and other kinds stay as they are. The order of the first of each group is kept.
 */
export function mergeBusStops(pois: readonly Poi[], origin: GeoPoint): Poi[] {
    return groupBusStops(pois, origin).map((group) => group.poi);
}

/** Like `mergeBusStops`, together with the platforms of each stop. */
export function groupBusStops(pois: readonly Poi[], origin: GeoPoint): StopGroup[] {
    const projection = new LocalProjection(origin);
    const groups: { pois: Poi[]; points: { x: number; z: number }[] }[] = [];
    const result: (Poi | (typeof groups)[number])[] = [];
    for (const poi of pois) {
        if (poi.kind !== 'bus_stop' || poi.name === undefined) {
            result.push(poi);
            continue;
        }
        const point = projection.toLocal(poi.position, 0);
        const key = normalisedName(poi.name);
        const group = groups.find(
            (g) =>
                normalisedName(g.pois[0]!.name!) === key &&
                g.points.some((p) => Math.hypot(p.x - point.x, p.z - point.z) <= BUS_STOP_MERGE_DISTANCE_M)
        );
        if (group) {
            group.pois.push(poi);
            group.points.push(point);
        } else {
            const created = { pois: [poi], points: [point] };
            groups.push(created);
            result.push(created);
        }
    }
    return result.map((entry) => {
        if (!('points' in entry)) return { poi: entry, platforms: [entry] };
        const [first] = entry.pois;
        if (entry.pois.length === 1) return { poi: first!, platforms: entry.pois };
        const lon = entry.pois.reduce((sum, poi) => sum + poi.position.lon, 0) / entry.pois.length;
        const lat = entry.pois.reduce((sum, poi) => sum + poi.position.lat, 0) / entry.pois.length;
        return { poi: { ...first!, ...mergedStopFacts(entry.pois), position: { lon, lat } }, platforms: entry.pois };
    });
}

/**
 * A route serves a stop whose platform it lists, or whose own stop lies at most this far from a platform: older routes
 * list the stop positions on the road only, a few metres from the bus stop beside it.
 */
export const ROUTE_STOP_DISTANCE_M = 30;

/** The bus routes serving a stop, by its platforms (`ROUTE_STOP_DISTANCE_M`). */
export function routesServing(platforms: readonly Poi[], routes: readonly BusRoute[], projection: LocalProjection): BusRoute[] {
    const ids = new Set(platforms.map((poi) => poi.id));
    const points = platforms.map((poi) => projection.toLocal(poi.position, 0));
    return routes.filter((route) =>
        route.stops.some((stop) => {
            if (ids.has(stop.id)) return true;
            const p = projection.toLocal(stop.position, 0);
            return points.some((q) => Math.hypot(p.x - q.x, p.z - q.z) <= ROUTE_STOP_DISTANCE_M);
        })
    );
}

/** One line at a stop: its number (or name) and where its buses go from there, e.g. `40` to `Bezau` and `Faschina`. */
export interface StopLine {
    /** `line:40`, else `line:` and the route's name. */
    id: string;
    /** `Line 40`, else the route's name. */
    label: string;
    ref?: string;
    destinations: string[];
    /** Its routes (one per direction). */
    routeIds: string[];
}

/**
 * The lines of the routes serving a stop, one per number (both directions of a line are two routes): the destinations of
 * its routes, each once, by number (`2` before `10`). Routes without a number are lines by their name.
 */
export function stopLines(routes: readonly BusRoute[]): StopLine[] {
    const lines = new Map<string, StopLine>();
    for (const route of routes) {
        const key = route.ref ?? route.name ?? route.id;
        const line = lines.get(key) ?? {
            id: `line:${key}`,
            label: route.ref !== undefined ? `Line ${route.ref}` : (route.name ?? 'Bus'),
            ...(route.ref !== undefined && { ref: route.ref }),
            destinations: [],
            routeIds: [],
        };
        if (route.to !== undefined && !line.destinations.includes(route.to)) line.destinations.push(route.to);
        line.routeIds.push(route.id);
        lines.set(key, line);
    }
    return [...lines.entries()].sort(([a], [b]) => naturalOrder(a, b)).map(([, line]) => line);
}

const naturalOrder = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

const DEPARTURE_BOARD_RANK = { none: 0, timetable: 1, realtime: 2 } as const;
const WHEELCHAIR_RANK = { no: 0, limited: 1, yes: 2 } as const;

/**
 * Facts of the platforms of one stop together: every line once; equipment found at any platform (a shelter on one side
 * of the road is a shelter of the stop), the best departures board and wheelchair access; operator and network of the first
 * that has one.
 */
function mergedStopFacts(platforms: readonly Poi[]): Partial<Poi> {
    const any = (key: 'shelter' | 'bench' | 'lit'): boolean | undefined => {
        const values = platforms.map((poi) => poi[key]).filter((value) => value !== undefined);
        return values.length > 0 ? values.some((value) => value) : undefined;
    };
    const best = <K extends 'departuresBoard' | 'wheelchair'>(key: K, rank: Record<NonNullable<Poi[K]>, number>): Poi[K] =>
        platforms
            .map((poi) => poi[key])
            .filter((value): value is NonNullable<Poi[K]> => value !== undefined)
            .sort((a, b) => rank[b] - rank[a])[0];
    const routeRefs = [...new Set(platforms.flatMap((poi) => poi.routeRefs ?? []))];
    const facts: Partial<Poi> = {
        operator: platforms.find((poi) => poi.operator !== undefined)?.operator,
        network: platforms.find((poi) => poi.network !== undefined)?.network,
        routeRefs: routeRefs.length > 0 ? routeRefs : undefined,
        shelter: any('shelter'),
        bench: any('bench'),
        lit: any('lit'),
        departuresBoard: best('departuresBoard', DEPARTURE_BOARD_RANK),
        wheelchair: best('wheelchair', WHEELCHAIR_RANK),
    };
    return Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined));
}

/**
 * A parking lot whose centre lies farther than this from every road (tracks and paths are no roads) is reached by a
 * track only, which is rarely cleared in winter. Generous, as a large lot's centre lies away from its road.
 */
export const PARKING_ROAD_DISTANCE_M = 60;
/** Parking lots farther than this from every lift end are of no use to skiers (summer and village parking). */
export const PARKING_LIFT_DISTANCE_M = 1000;

/**
 * Leaves out the parking lots skiers cannot use in winter (FR-FEAT-008), as OSM rarely tags winter closures: those
 * farther than `PARKING_ROAD_DISTANCE_M` from every road and those farther than `PARKING_LIFT_DISTANCE_M` from every
 * lift end (bottom or top station). Without roads (failed to load, none mapped) or lifts (no ski area), that test is skipped.
 * Other points of interest pass.
 */
export function withReachableParking(
    pois: readonly Poi[],
    roads: readonly Road[] | undefined,
    skiFeatures: readonly SkiFeature[] | undefined
): Poi[] {
    const parking = pois.filter((poi) => poi.kind === 'parking');
    if (parking.length === 0) return [...pois];
    const projection = new LocalProjection(parking[0]!.position);
    const local = (p: GeoPoint): { x: number; z: number } => projection.toLocal(p, 0);
    const roadLines = roads?.map((road) => road.line.map(local));
    const liftEnds = skiFeatures
        ?.flatMap((feature) => (feature.kind === 'lift' ? feature.lines : []))
        .flatMap((line) => (line.length > 0 ? [local(line[0]!), local(line.at(-1)!)] : []));
    const nearRoad = (p: { x: number; z: number }): boolean =>
        roadLines === undefined ||
        roadLines.length === 0 ||
        roadLines.some((line) => line.some((a, i) => i > 0 && distanceToSegment(p, line[i - 1]!, a) <= PARKING_ROAD_DISTANCE_M));
    const nearLift = (p: { x: number; z: number }): boolean =>
        liftEnds === undefined ||
        liftEnds.length === 0 ||
        liftEnds.some((end) => Math.hypot(end.x - p.x, end.z - p.z) <= PARKING_LIFT_DISTANCE_M);
    return pois.filter((poi) => {
        if (poi.kind !== 'parking') return true;
        const p = local(poi.position);
        return nearLift(p) && nearRoad(p);
    });
}

const normalisedName = (name: string): string => name.trim().toLowerCase();

/** Route lines lie this far above the terrain, above the drawn roads. */
const ROUTE_LIFT_M = 2;

/**
 * Targets of the bus stops, train stations and parking lots (FR-FEAT-008), like the restaurants' (`buildPoiTargets`):
 * hit around their location and on their building; bus stops of one name merged (`groupBusStops`). Pins of public
 * transport and of parking are shown separately (`publicTransportPins`, `parkingPins`). A stop served by bus routes
 * (FR-FEAT-020) lists their lines and carries the ways of each line in the region (`busLines`), highlighted one at a time
 * from the details panel.
 */
export function buildTransport(
    pois: readonly Poi[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: { buildings: BuildingStyle; transport: TransportStyle; cableHeight: number },
    options: { publicTransportPins: boolean; parkingPins: boolean; units?: UnitSystem | undefined },
    routes: readonly BusRoute[] = []
): PoiTargets {
    const projection = new LocalProjection(model.origin);
    const groups = groupBusStops(pois.filter(isTransport), model.origin);
    const stops = routes.length > 0 ? stopsOfRoutes(groups, routes, model, projection) : new Map<string, RouteStop[]>();
    const served = new Map<string, StopLine[]>();
    const markers = groups.map(({ poi, platforms }): PoiMarker => {
        const publicTransport = isPublicTransport(poi);
        const color =
            poi.kind === 'station'
                ? style.transport.stationColor
                : publicTransport
                  ? style.transport.publicTransportColor
                  : style.transport.parkingColor;
        const id = stopTargetId(poi);
        const stopRoutes = publicTransport ? routesServing(platforms, routes, projection) : [];
        const lines = stopLines(stopRoutes);
        if (lines.length > 0) served.set(id, lines);
        const busLines = lines.map((line) => busLineInfo(line, id, routes, stops));
        return {
            id,
            buildingId: poi.id,
            position: poi.position,
            color,
            icon: ICONS[poi.kind as TransportKind],
            pin: publicTransport ? options.publicTransportPins : options.parkingPins,
            // a parking lot in a building that is not its own belongs to that building (hotel, apartments, house), unless
            // it is a lift station's garage
            // a bus stop stands at the road, never on a building (shelter, house, station) it lies in or next to
            ...(poi.kind === 'bus_stop' && { standalone: true }),
            ...(poi.kind === 'parking' && { inBuilding: (category: BuildingCategory) => category === 'lift-station' }),
            describe: (elevationM) => ({
                ...transportInfo(poi, elevationM, color, stopRoutes, lines, options.units),
                ...(busLines.length > 0 && { busLines }),
            }),
        };
    });
    const result = buildPoiTargets(markers, buildings, model, style.buildings, style.cableHeight, { pins: true });
    if (served.size === 0) return result;
    const byId = new Map(routes.map((route) => [route.id, route]));
    const targetsById = new Map(result.targets.map((target) => [target.id, target]));
    // the pin of a stop: on its roof (`flagAnchor`), else on the ground
    const pinAt = (targetId: string, position: GeoPoint): Vec3 => {
        const anchor = targetsById.get(targetId)?.flagAnchor;
        if (anchor) return anchor;
        const { x, z } = projection.toLocal(position, 0);
        return { x, y: terrainHeightAt(model, x, z), z };
    };
    const draped = new Map<string, Vec3[][]>();
    const routeLines = (id: string): Vec3[][] => {
        let lines = draped.get(id);
        if (!lines) {
            lines = drapeRoute(byId.get(id)!, model, projection);
            draped.set(id, lines);
        }
        return lines;
    };
    const targets = result.targets.map((target): FeatureTarget => {
        const lines = served.get(target.id);
        if (!lines) return target;
        const busLines = lines.map((line) => {
            const lineStops = new Map(line.routeIds.flatMap((id) => stops.get(id) ?? []).map((stop) => [stop.targetId, stop]));
            return {
                id: line.id,
                lines: line.routeIds.flatMap(routeLines),
                stops: [...lineStops.values()].map((stop) => ({ targetId: stop.targetId, position: pinAt(stop.targetId, stop.position) })),
            };
        });
        return { ...target, busLines };
    });
    return { ...result, targets };
}

const stopTargetId = (poi: Poi): string => `transport-${poi.id}`;

/** A stop of a route as shown: the merged stop it belongs to. */
interface RouteStop {
    targetId: string;
    title: string;
    position: GeoPoint;
}

/**
 * The shown stops of every route in its order, each once in a row (a route lists the stop position and the platform of
 * one stop): a route stop belongs to the bus stop listing it as a platform, else to one within `ROUTE_STOP_DISTANCE_M`
 * (the nearest). Stops outside the model and route stops without a bus stop are left out.
 */
function stopsOfRoutes(
    groups: readonly StopGroup[],
    routes: readonly BusRoute[],
    model: TerrainModel,
    projection: LocalProjection
): Map<string, RouteStop[]> {
    const { min, max } = model.bounds;
    const candidates = groups.flatMap(({ poi, platforms }) => {
        if (!isPublicTransport(poi)) return [];
        const center = projection.toLocal(poi.position, 0);
        if (center.x < min.x || center.x > max.x || center.z < min.z || center.z > max.z) return [];
        const stop: RouteStop = { targetId: stopTargetId(poi), title: poi.name ?? transportCategory(poi), position: poi.position };
        return [{ stop, ids: new Set(platforms.map((p) => p.id)), points: platforms.map((p) => projection.toLocal(p.position, 0)) }];
    });
    const byPlatform = new Map(candidates.flatMap((c) => [...c.ids].map((id) => [id, c.stop] as const)));
    const result = new Map<string, RouteStop[]>();
    for (const route of routes) {
        const ordered: RouteStop[] = [];
        for (const routeStop of route.stops) {
            let stop = byPlatform.get(routeStop.id);
            if (!stop) {
                const p = projection.toLocal(routeStop.position, 0);
                let best = ROUTE_STOP_DISTANCE_M;
                for (const candidate of candidates) {
                    for (const q of candidate.points) {
                        const distance = Math.hypot(p.x - q.x, p.z - q.z);
                        if (distance <= best) {
                            best = distance;
                            stop = candidate.stop;
                        }
                    }
                }
            }
            if (stop && ordered.at(-1)?.targetId !== stop.targetId) ordered.push(stop);
        }
        result.set(route.id, ordered);
    }
    return result;
}

/** The panel content of a line: every direction (route) with its stops in the region. */
function busLineInfo(
    line: StopLine,
    stopTargetId: string,
    routes: readonly BusRoute[],
    stops: ReadonlyMap<string, RouteStop[]>
): BusLineInfo {
    const directions = line.routeIds.map((id): BusLineDirection => {
        const route = routes.find((candidate) => candidate.id === id)!;
        return {
            ...(route.from !== undefined && { from: route.from }),
            ...(route.to !== undefined && { to: route.to }),
            stops: (stops.get(id) ?? []).map(({ targetId, title }) => ({ targetId, title })),
        };
    });
    return { id: line.id, label: line.label, stopTargetId, directions };
}

/** The ways of a route inside the model, on the terrain. */
function drapeRoute(route: BusRoute, model: TerrainModel, projection: LocalProjection): Vec3[][] {
    const spacing = sampleSpacing(model) * 2;
    return route.lines.flatMap((line) =>
        clipToBounds(project(line, projection), model.bounds).map((piece) =>
            densify(piece, spacing).map((p) => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + ROUTE_LIFT_M, z: p.z }))
        )
    );
}

const DEPARTURE_BOARDS: Readonly<Record<NonNullable<Poi['departuresBoard']>, string>> = {
    realtime: 'Live display',
    timetable: 'Timetable',
    none: 'None',
};
const WHEELCHAIR: Readonly<Record<NonNullable<Poi['wheelchair']>, string>> = { yes: 'Yes', limited: 'Limited', no: 'No' };

function transportInfo(
    poi: Poi,
    elevationM: number,
    color: HexColor,
    routes: readonly BusRoute[],
    routeLines: readonly StopLine[],
    units: UnitSystem = DEFAULT_UNITS
): FeatureInfo {
    const category = transportCategory(poi);
    const spaces = poi.capacity !== undefined ? `${poi.capacity} ${poi.capacity === 1 ? 'space' : 'spaces'}` : undefined;
    const routeRefs = new Set(routeLines.flatMap((line) => (line.ref !== undefined ? [line.ref] : [])));
    // lines mapped at the stop without a route relation
    const otherRefs = (poi.routeRefs ?? []).filter((ref) => !routeRefs.has(ref));
    const allRefs = [...routeRefs, ...otherRefs].sort(naturalOrder);
    const lines = allRefs.length > 0 ? allRefs.join(', ') : undefined;
    const network = poi.network ?? commonValue(routes.map((route) => route.network));
    const facts: FeatureFact[] = [];
    const add = (icon: FactIcon, label: string, value: string | undefined): void => {
        if (value !== undefined) facts.push({ icon, label, value });
    };
    const yesNo = (value: boolean | undefined): string | undefined => (value === undefined ? undefined : value ? 'Yes' : 'No');
    add('spaces', 'Spaces', poi.capacity !== undefined ? String(poi.capacity) : undefined);
    add('wheelchair', 'Disabled spaces', poi.disabledSpaces !== undefined ? String(poi.disabledSpaces) : undefined);
    add('fee', 'Fee', yesNo(poi.fee));
    add(
        'fee',
        'Price',
        poi.charge
            ?.split(';')
            .map((part) => part.trim())
            .join(', ')
    );
    add('time', 'Opening hours', poi.openingHours);
    add('park-ride', 'Park & Ride', poi.parkRide ? 'Yes' : undefined);
    for (const line of routeLines) {
        facts.push({
            icon: 'lines',
            label: line.label,
            value: line.destinations.length > 0 ? line.destinations.join(' / ') : '–',
            busLineId: line.id,
        });
    }
    add('lines', routeLines.length > 0 ? 'Other lines' : 'Lines', otherRefs.length > 0 ? otherRefs.join(', ') : undefined);
    add('departures', 'Departures', poi.departuresBoard !== undefined ? DEPARTURE_BOARDS[poi.departuresBoard] : undefined);
    add('shelter', 'Shelter', yesNo(poi.shelter));
    add('bench', 'Bench', yesNo(poi.bench));
    add('lit', 'Lit', yesNo(poi.lit));
    add('wheelchair', 'Wheelchair', poi.wheelchair !== undefined ? WHEELCHAIR[poi.wheelchair] : undefined);
    add('operator', 'Operator', poi.operator);
    add('network', 'Network', network);
    add('elevation', 'Elevation', formatElevation(elevationM, units));
    return {
        kind: 'transport',
        icon: ICONS[poi.kind as TransportKind],
        title: poi.name ?? category,
        subtitle: [poi.name !== undefined ? category : undefined, spaces, lines !== undefined ? `Lines ${lines}` : undefined]
            .filter((part) => part !== undefined)
            .join(' · '),
        category,
        colors: [color],
        facts,
    };
}

/** The value all given values share, if there is one. */
function commonValue(values: readonly (string | undefined)[]): string | undefined {
    const distinct = new Set(values.filter((value) => value !== undefined));
    return distinct.size === 1 ? [...distinct][0] : undefined;
}

/**
 * Whether two names name the same stop, as OSM spells them differently in a route's `from` / `to` and at the stop: case,
 * accents and punctuation aside, every word of one appears in the other (`St. Anton Terminal West` and
 * `St.Anton am Arlberg, Terminal West`).
 */
export function sameStopName(a: string, b: string): boolean {
    const words = (name: string): Set<string> =>
        new Set(
            name
                .normalize('NFKD')
                .replace(/\p{M}/gu, '')
                .toLowerCase()
                .split(/[^\p{L}\p{N}]+/u)
                .filter((word) => word.length > 0)
        );
    const [x, y] = [words(a), words(b)];
    const [shorter, longer] = x.size <= y.size ? [x, y] : [y, x];
    return shorter.size > 0 && [...shorter].every((word) => longer.has(word));
}
