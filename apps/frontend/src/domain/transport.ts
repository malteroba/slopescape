import type { Building, BuildingCategory } from './building';
import type { FactIcon, FeatureFact, FeatureInfo } from './feature-info';
import type { GeoPoint } from './geo';
import type { PinIcon } from './labels';
import { LocalProjection } from './local-projection';
import type { Poi } from './poi';
import { type PoiMarker, type PoiTargets, buildPoiTargets } from './poi-targets';
import { distanceToSegment } from './polygon-2d';
import type { BuildingStyle, HexColor, TransportStyle } from './rendering-style';
import type { Road } from './road';
import type { SkiFeature } from './ski-feature';
import type { TerrainModel } from './terrain-model';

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

/**
 * Bus stops of the same name within `BUS_STOP_MERGE_DISTANCE_M` of each other as one stop at their mean position (the
 * id of the first); unnamed stops and other kinds stay as they are. The order of the first of each group is kept.
 */
export function mergeBusStops(pois: readonly Poi[], origin: GeoPoint): Poi[] {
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
        if (!('points' in entry)) return entry;
        const [first] = entry.pois;
        if (entry.pois.length === 1) return first!;
        const lon = entry.pois.reduce((sum, poi) => sum + poi.position.lon, 0) / entry.pois.length;
        const lat = entry.pois.reduce((sum, poi) => sum + poi.position.lat, 0) / entry.pois.length;
        return { ...first!, ...mergedStopFacts(entry.pois), position: { lon, lat } };
    });
}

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

/**
 * Targets of the bus stops, train stations and parking lots (FR-FEAT-008), like the restaurants' (`buildPoiTargets`):
 * hit around their location and on their building; bus stops of one name merged (`mergeBusStops`). Pins of public
 * transport and of parking are shown separately (`publicTransportPins`, `parkingPins`).
 */
export function buildTransport(
    pois: readonly Poi[],
    buildings: readonly Building[],
    model: TerrainModel,
    style: { buildings: BuildingStyle; transport: TransportStyle; cableHeight: number },
    options: { publicTransportPins: boolean; parkingPins: boolean }
): PoiTargets {
    const markers = mergeBusStops(pois.filter(isTransport), model.origin).map((poi): PoiMarker => {
        const publicTransport = isPublicTransport(poi);
        const color = publicTransport ? style.transport.publicTransportColor : style.transport.parkingColor;
        return {
            id: `transport-${poi.id}`,
            buildingId: poi.id,
            position: poi.position,
            color,
            icon: ICONS[poi.kind as TransportKind],
            pin: publicTransport ? options.publicTransportPins : options.parkingPins,
            // a parking lot in a building that is not its own belongs to that building (hotel, apartments, house), unless
            // it is a lift station's garage
            ...(poi.kind === 'parking' && { inBuilding: (category: BuildingCategory) => category === 'lift-station' }),
            describe: (elevationM) => transportInfo(poi, elevationM, color),
        };
    });
    return buildPoiTargets(markers, buildings, model, style.buildings, style.cableHeight, { pins: true });
}

const DEPARTURE_BOARDS: Readonly<Record<NonNullable<Poi['departuresBoard']>, string>> = {
    realtime: 'Live display',
    timetable: 'Timetable',
    none: 'None',
};
const WHEELCHAIR: Readonly<Record<NonNullable<Poi['wheelchair']>, string>> = { yes: 'Yes', limited: 'Limited', no: 'No' };

function transportInfo(poi: Poi, elevationM: number, color: HexColor): FeatureInfo {
    const category = transportCategory(poi);
    const spaces = poi.capacity !== undefined ? `${poi.capacity} ${poi.capacity === 1 ? 'space' : 'spaces'}` : undefined;
    const lines = poi.routeRefs !== undefined ? poi.routeRefs.join(', ') : undefined;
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
    add('lines', 'Lines', lines);
    add('departures', 'Departures', poi.departuresBoard !== undefined ? DEPARTURE_BOARDS[poi.departuresBoard] : undefined);
    add('shelter', 'Shelter', yesNo(poi.shelter));
    add('bench', 'Bench', yesNo(poi.bench));
    add('lit', 'Lit', yesNo(poi.lit));
    add('wheelchair', 'Wheelchair', poi.wheelchair !== undefined ? WHEELCHAIR[poi.wheelchair] : undefined);
    add('operator', 'Operator', poi.operator);
    add('network', 'Network', poi.network);
    add('elevation', 'Elevation', `${Math.round(elevationM)} m`);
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
