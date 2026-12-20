import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmNode, type OsmTags, type OsmWay, isClosedRing, osmElementId } from './osm-element';

export type BuildingCategory = 'lift-station' | 'hut' | 'accommodation' | 'religious' | 'residential' | 'outbuilding' | 'other';

export type BuildingShape =
    | { type: 'footprint'; ring: LonLat[] }
    | {
          type: 'point';
          position: LonLat;
          /** Direction of the lift at the station in degrees clockwise from north. */
          bearingDeg?: number;
      };

export interface Building {
    /** OSM element; a multipolygon yields one building per outer ring, all with the relation's ID. */
    id: string;
    category: BuildingCategory;
    shape: BuildingShape;
    name?: string;
    height?: number;
    levels?: number;
}

/** A lift station node this close to a footprint belongs to that building, in metres. */
const STATION_MATCH_DISTANCE_M = 15;
const FEET_TO_METRES = 0.3048;
const MAX_HEIGHT_M = 1000;
const MAX_LEVELS = 200;

const GASTRONOMY = new Set(['restaurant', 'bar', 'cafe', 'fast_food', 'pub', 'biergarten']);
const HUT_TOURISM = new Set(['alpine_hut', 'wilderness_hut']);
const ACCOMMODATION_TOURISM = new Set(['hotel', 'guest_house', 'apartment', 'hostel', 'chalet', 'motel']);
const RELIGIOUS_BUILDINGS = new Set(['chapel', 'church', 'cathedral', 'shrine', 'temple']);
const RESIDENTIAL_BUILDINGS = new Set([
    'house',
    'detached',
    'semidetached_house',
    'apartments',
    'chalet',
    'farm',
    'residential',
    'terrace',
    'bungalow',
]);
const OUTBUILDINGS = new Set(['shed', 'garage', 'garages', 'service', 'roof', 'barn', 'farm_auxiliary', 'carport', 'stable', 'cowshed']);

/** Category of a building by its OSM tags; earlier rules win (`specs/05-data-sources.md`, "Buildings"). */
export function classifyBuilding(tags: OsmTags): BuildingCategory {
    const { building = '', amenity = '', tourism = '' } = tags;
    if (tags.aerialway === 'station' || building === 'transportation' || building === 'train_station') return 'lift-station';
    if (GASTRONOMY.has(amenity) || HUT_TOURISM.has(tourism) || building === 'hut' || building === 'cabin') return 'hut';
    if (ACCOMMODATION_TOURISM.has(tourism) || building === 'hotel') return 'accommodation';
    if (RELIGIOUS_BUILDINGS.has(building) || amenity === 'place_of_worship') return 'religious';
    if (RESIDENTIAL_BUILDINGS.has(building)) return 'residential';
    if (OUTBUILDINGS.has(building)) return 'outbuilding';
    return 'other';
}

/** OSM `height`: metres with an optional unit (`12`, `12.5 m`, `40 ft`, `40'`); undefined if not usable. */
export function parseHeight(value: string | undefined): number | undefined {
    const match = value
        ?.trim()
        .replace(',', '.')
        .match(/^(\d+(?:\.\d+)?)\s*(m|ft|')?$/);
    if (!match) return undefined;
    const height = Number(match[1]) * (match[2] === 'ft' || match[2] === "'" ? FEET_TO_METRES : 1);
    return height > 0 && height <= MAX_HEIGHT_M ? height : undefined;
}

/** OSM `building:levels`; undefined if not a positive number. */
export function parseLevels(value: string | undefined): number | undefined {
    const levels = Number(value?.trim().replace(',', '.'));
    return value !== undefined && Number.isFinite(levels) && levels > 0 && levels <= MAX_LEVELS ? levels : undefined;
}

/**
 * Buildings with a footprint, plus lift stations mapped as a node only (FR-FEAT-004). A station node in or next
 * to a footprint marks that building as a lift station instead.
 */
export const BUILDINGS_LAYER: MapLayerDefinition<Building> = {
    id: 'buildings',
    version: 1,
    selectors: [
        { types: ['way', 'relation'], key: 'building' },
        { types: ['node', 'way'], key: 'aerialway', value: 'station' },
        // the lift lines give the direction of stations mapped as a node
        { types: ['way'], key: 'aerialway' },
    ],
    toFeatures: buildingsFrom,
};

function buildingsFrom(elements: readonly OsmElement[]): Building[] {
    const buildings: Building[] = [];
    const stations: OsmNode[] = [];
    const lifts: OsmWay[] = [];
    for (const element of elements) {
        if (element.type === 'node') {
            if (element.tags.aerialway === 'station') stations.push(element);
            continue;
        }
        if (element.type === 'way' && element.tags.aerialway !== undefined && element.tags.aerialway !== 'station') {
            lifts.push(element);
        }
        const isBuilding = (element.tags.building ?? 'no') !== 'no' || element.tags.aerialway === 'station';
        if (isBuilding) buildings.push(...footprints(element));
    }
    for (const station of stations) {
        const building = buildingNear(buildings, station.position);
        if (building) {
            if (building.category === 'other') building.category = 'lift-station';
            continue;
        }
        const bearingDeg = liftBearingAt(lifts, station.position);
        buildings.push({
            ...properties(station),
            category: 'lift-station',
            shape: { type: 'point', position: station.position, ...(bearingDeg !== undefined && { bearingDeg }) },
        });
    }
    return buildings;
}

function footprints(element: OsmWay | Exclude<OsmElement, OsmNode | OsmWay>): Building[] {
    const rings =
        element.type === 'way'
            ? [element.geometry]
            : element.members.filter((member) => member.role === 'outer').map((member) => member.geometry);
    return rings.filter(isClosedRing).map((ring) => ({
        ...properties(element),
        category: classifyBuilding(element.tags),
        shape: { type: 'footprint', ring: ring.slice(0, -1) },
    }));
}

function properties(element: OsmElement): Omit<Building, 'category' | 'shape'> {
    const { name } = element.tags;
    const height = parseHeight(element.tags.height);
    const levels = parseLevels(element.tags['building:levels']);
    return {
        id: osmElementId(element),
        ...(name !== undefined && { name }),
        ...(height !== undefined && { height }),
        ...(levels !== undefined && { levels }),
    };
}

/** The building whose footprint contains `point` or is closest to it within the match distance. */
function buildingNear(buildings: readonly Building[], point: LonLat): Building | undefined {
    let best: Building | undefined;
    let bestDistance = STATION_MATCH_DISTANCE_M;
    for (const building of buildings) {
        if (building.shape.type !== 'footprint') continue;
        const distance = distanceToRing(building.shape.ring, point);
        if (distance <= bestDistance) {
            best = building;
            bestDistance = distance;
        }
    }
    return best;
}

/** Metres from `point` to the polygon `ring`; 0 inside. Equirectangular around the point, fine for short distances. */
function distanceToRing(ring: readonly LonLat[], point: LonLat): number {
    const toLocal = localMetres(point);
    const local = ring.map(toLocal);
    let inside = false;
    let distance = Infinity;
    for (let i = 0, j = local.length - 1; i < local.length; j = i++) {
        const [ax, ay] = local[i]!;
        const [bx, by] = local[j]!;
        if (ay > 0 !== by > 0 && 0 < ((bx - ax) * (0 - ay)) / (by - ay) + ax) inside = !inside;
        distance = Math.min(distance, distanceToSegment(ax, ay, bx, by));
    }
    return inside ? 0 : distance;
}

/** Distance from the origin to the segment a–b. */
function distanceToSegment(ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSq));
    return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Direction of the lift line passing through `point`, in degrees clockwise from north. */
function liftBearingAt(lifts: readonly OsmWay[], point: LonLat): number | undefined {
    for (const lift of lifts) {
        const i = lift.geometry.findIndex(([lon, lat]) => lon === point[0] && lat === point[1]);
        if (i < 0) continue;
        const from = lift.geometry[Math.max(i - 1, 0)]!;
        const to = lift.geometry[Math.min(i + 1, lift.geometry.length - 1)]!;
        const [x, y] = localMetres(from)(to);
        if (x === 0 && y === 0) continue;
        return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
    }
    return undefined;
}

/** Equirectangular projection to metres east/north of `origin`. */
function localMetres(origin: LonLat): (point: LonLat) => [number, number] {
    const metresPerDegLat = 111_195;
    const metresPerDegLon = metresPerDegLat * Math.cos((origin[1] * Math.PI) / 180);
    return ([lon, lat]) => [(lon - origin[0]) * metresPerDegLon, (lat - origin[1]) * metresPerDegLat];
}
