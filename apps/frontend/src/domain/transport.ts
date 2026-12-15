import type { Building } from './building';
import type { FeatureFact, FeatureInfo } from './feature-info';
import type { GeoPoint } from './geo';
import type { PinIcon } from './labels';
import { LocalProjection } from './local-projection';
import type { Poi } from './poi';
import { type PoiMarker, type PoiTargets, buildPoiTargets } from './poi-targets';
import type { BuildingStyle, HexColor, TransportStyle } from './rendering-style';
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

/** Whether a point of interest is shown as transport: bus stops, train stations and parking lots off the road. */
export function isTransport(poi: Poi): boolean {
    if (poi.category !== 'transport' || !(TRANSPORT_KINDS as readonly string[]).includes(poi.kind)) return false;
    return poi.kind !== 'parking' || poi.parkingType === undefined || !STREET_PARKING.has(poi.parkingType);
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
        return { ...first!, position: { lon, lat } };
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
            describe: (elevationM) => transportInfo(poi, elevationM, color),
        };
    });
    return buildPoiTargets(markers, buildings, model, style.buildings, style.cableHeight, { pins: true });
}

function transportInfo(poi: Poi, elevationM: number, color: HexColor): FeatureInfo {
    const category = transportCategory(poi);
    const spaces = poi.capacity !== undefined ? `${poi.capacity} ${poi.capacity === 1 ? 'space' : 'spaces'}` : undefined;
    const facts: FeatureFact[] = [];
    if (spaces !== undefined) facts.push({ icon: 'spaces', label: 'Spaces', value: String(poi.capacity) });
    if (poi.fee !== undefined) facts.push({ icon: 'fee', label: 'Fee', value: poi.fee ? 'Yes' : 'No' });
    facts.push({ icon: 'elevation', label: 'Elevation', value: `${Math.round(elevationM)} m` });
    return {
        kind: 'transport',
        icon: ICONS[poi.kind as TransportKind],
        title: poi.name ?? category,
        subtitle: [poi.name !== undefined ? category : undefined, spaces].filter((part) => part !== undefined).join(' · '),
        category,
        colors: [color],
        facts,
    };
}
