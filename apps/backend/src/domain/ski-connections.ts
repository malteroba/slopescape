import type { GeoPoint } from './bounding-box';
import { ExtentBuilder, type GeoExtent, metresPerDegreeLat, metresPerDegreeLon } from './geo-extent';

/** A point of a lift or run; without an elevation it is not used for connections. */
export interface TrackPoint extends GeoPoint {
    readonly elevationM?: number;
}

/** Longest way between two ski areas without a lift or run, in metres. */
const MAX_TRANSFER_M = 100;
/** Climb on that way that still counts as level, in metres. */
const MAX_CLIMB_M = 15;
/** Distance between the points where a run can be left or joined, in metres. */
const SPACING_M = 40;
/** Cells of the search grid, at least `MAX_TRANSFER_M` wide (in longitude up to 78° N/S). */
const CELL_LAT_DEG = 0.0009;
const CELL_LON_DEG = 0.0045;

/** One line; flat `[lon, lat, elevation, …]` in micro-degrees and decimetres, as an import holds all runs at once. */
interface Track {
    readonly isLift: boolean;
    readonly points: Int32Array;
}

interface AreaTracks {
    readonly extent: ExtentBuilder;
    readonly tracks: Track[];
}

/** Flat `[lon, lat, elevation, …]` in degrees and metres by grid cell. */
type Grid = Map<number, number[]>;

interface AreaGrids {
    /** Where the area can be left: anywhere on a run, at the top of a lift. */
    readonly exits: Grid;
    /** Where it can be entered: anywhere on a run, at the bottom of a lift. */
    readonly entries: Grid;
}

/**
 * Finds the ski areas a skier can combine (ADR-0035): they share a lift or downhill run, or one can change over in
 * both directions, from a run or the top of a lift to a run or the bottom of a lift of the other area within 100 m
 * and without a climb. A neighbour behind a ridge is not connected, however close it looks on the map.
 */
export class SkiConnections {
    private readonly areas = new Map<string, AreaTracks>();
    private readonly connections = new Map<string, Set<string>>();

    /** Adds a lift or downhill run of the given ski areas. */
    add(areaIds: readonly string[], isLift: boolean, lines: readonly (readonly TrackPoint[])[]): void {
        for (const line of lines) {
            const points = line.flatMap(({ lon, lat, elevationM }) =>
                elevationM === undefined ? [] : [Math.round(lon * 1e6), Math.round(lat * 1e6), Math.round(elevationM * 10)]
            );
            if (points.length < 6) continue;
            const track: Track = { isLift, points: Int32Array.from(points) };
            for (const id of areaIds) {
                let area = this.areas.get(id);
                if (!area) this.areas.set(id, (area = { extent: new ExtentBuilder(), tracks: [] }));
                area.tracks.push(track);
                for (const point of line) area.extent.add(point);
            }
        }
        for (const a of areaIds) for (const b of areaIds) if (a < b) this.connect(a, b);
    }

    /** The directly connected ski areas of every ski area that has any. */
    find(): ReadonlyMap<string, ReadonlySet<string>> {
        const grids = new Map<string, AreaGrids>();
        const gridsOf = (id: string, { tracks }: AreaTracks): AreaGrids => {
            let found = grids.get(id);
            if (!found) grids.set(id, (found = toGrids(tracks)));
            return found;
        };
        const areas = [...this.areas]
            .map(([id, area]) => ({ id, area, extent: area.extent.extent()! }))
            .sort((a, b) => a.extent.minLon - b.extent.minLon);
        for (const [i, a] of areas.entries()) {
            for (let j = i + 1; j < areas.length; j++) {
                const b = areas[j]!;
                if (b.extent.minLon > a.extent.maxLon + CELL_LON_DEG) break;
                if (!near(a.extent, b.extent) || this.connections.get(a.id)?.has(b.id)) continue;
                const gridsA = gridsOf(a.id, a.area);
                const gridsB = gridsOf(b.id, b.area);
                if (canChange(gridsA.exits, gridsB.entries) && canChange(gridsB.exits, gridsA.entries)) this.connect(a.id, b.id);
            }
        }
        return this.connections;
    }

    private connect(a: string, b: string): void {
        for (const [from, to] of [
            [a, b],
            [b, a],
        ] as const) {
            const others = this.connections.get(from);
            if (others) others.add(to);
            else this.connections.set(from, new Set([to]));
        }
    }
}

/** A group number for every connected ski area: areas connected directly or through others have the same one. */
export function connectedGroups(connections: ReadonlyMap<string, ReadonlySet<string>>): ReadonlyMap<string, number> {
    const groups = new Map<string, number>();
    let group = 0;
    for (const start of connections.keys()) {
        if (groups.has(start)) continue;
        group++;
        const pending = [start];
        for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
            if (groups.has(id)) continue;
            groups.set(id, group);
            pending.push(...(connections.get(id) ?? []));
        }
    }
    return groups;
}

/** Extents that overlap or lie within one grid cell of each other in latitude; longitude is checked by the caller. */
const near = (a: GeoExtent, b: GeoExtent): boolean =>
    a.minLat <= b.maxLat + CELL_LAT_DEG && b.minLat <= a.maxLat + CELL_LAT_DEG && b.minLon <= a.maxLon + CELL_LON_DEG;

function toGrids(tracks: readonly Track[]): AreaGrids {
    const grids: AreaGrids = { exits: new Map(), entries: new Map() };
    for (const { isLift, points } of tracks) {
        if (isLift) {
            const last = points.length - 3;
            const [bottom, top] = points[2]! <= points[last + 2]! ? [0, last] : [last, 0];
            addPoint(grids.entries, points[bottom]! / 1e6, points[bottom + 1]! / 1e6, points[bottom + 2]! / 10);
            addPoint(grids.exits, points[top]! / 1e6, points[top + 1]! / 1e6, points[top + 2]! / 10);
            continue;
        }
        for (const [lon, lat, elevationM] of alongRun(points)) {
            addPoint(grids.exits, lon, lat, elevationM);
            addPoint(grids.entries, lon, lat, elevationM);
        }
    }
    return grids;
}

/** Points of a run at most `SPACING_M` apart. */
function* alongRun(points: Int32Array): Iterable<[lon: number, lat: number, elevationM: number]> {
    for (let i = 0; i < points.length; i += 3) {
        const lon = points[i]! / 1e6;
        const lat = points[i + 1]! / 1e6;
        const elevationM = points[i + 2]! / 10;
        yield [lon, lat, elevationM];
        if (i + 3 >= points.length) return;
        const dLon = points[i + 3]! / 1e6 - lon;
        const dLat = points[i + 4]! / 1e6 - lat;
        const dElevation = points[i + 5]! / 10 - elevationM;
        const steps = Math.ceil(Math.hypot(dLon * metresPerDegreeLon(lat), dLat * metresPerDegreeLat()) / SPACING_M);
        for (let k = 1; k < steps; k++) yield [lon + (dLon * k) / steps, lat + (dLat * k) / steps, elevationM + (dElevation * k) / steps];
    }
}

const cellKey = (x: number, y: number): number => x * 1_000_000 + y;

function addPoint(grid: Grid, lon: number, lat: number, elevationM: number): void {
    const key = cellKey(Math.floor(lon / CELL_LON_DEG), Math.floor(lat / CELL_LAT_DEG));
    const cell = grid.get(key);
    if (cell) cell.push(lon, lat, elevationM);
    else grid.set(key, [lon, lat, elevationM]);
}

/** True if some exit has an entry within `MAX_TRANSFER_M` that lies at most `MAX_CLIMB_M` higher. */
function canChange(exits: Grid, entries: Grid): boolean {
    for (const cell of exits.values()) {
        const x = Math.floor(cell[0]! / CELL_LON_DEG);
        const y = Math.floor(cell[1]! / CELL_LAT_DEG);
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const other = entries.get(cellKey(x + dx, y + dy));
                if (other && cellsTouch(cell, other)) return true;
            }
        }
    }
    return false;
}

function cellsTouch(exits: readonly number[], entries: readonly number[]): boolean {
    const perDegreeLon = metresPerDegreeLon(exits[1]!);
    for (let i = 0; i < exits.length; i += 3) {
        for (let j = 0; j < entries.length; j += 3) {
            if (entries[j + 2]! > exits[i + 2]! + MAX_CLIMB_M) continue;
            const dx = (entries[j]! - exits[i]!) * perDegreeLon;
            const dy = (entries[j + 1]! - exits[i + 1]!) * metresPerDegreeLat();
            if (dx * dx + dy * dy <= MAX_TRANSFER_M ** 2) return true;
        }
    }
    return false;
}
