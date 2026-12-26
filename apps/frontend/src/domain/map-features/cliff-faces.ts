import { LocalProjection } from '@/domain/geometry/local-projection';
import { ISO, MaskGrid } from '@/domain/geometry/mask-grid';
import { clipToBounds, project, withoutRepeats } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Cliff } from '@/domain/map-data/cliff';
import type { Vec3 } from '@/domain/shared/geo';
import { gridHash } from '@/domain/shared/hash';
import type { Point2 } from '@/domain/shared/point';
import type { CliffStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import type { ForestAisle } from './forest-aisles';
import { type GroundStyle, rockColors } from './land-cover-ground';

/** Step across the line in which the ground is probed, in metres. */
const PROBE_M = 3;
/** Ground from this slope on belongs to the face. */
const STEEP = Math.tan((40 * Math.PI) / 180);
/** The mapped line may miss the edge in the elevation data: the face starts at steep ground this far above or below it. */
const SEARCH_ABOVE_M = 12;
const SEARCH_BELOW_M = 18;
/** Reach of a face where the elevation data shows no steep ground, or hardly any. */
const MIN_REACH_M = 6;
/** Faces that open ground (runs, roads, water) leaves less room than this are left out. */
const MIN_FREE_M = 4;
/** Height a face is shaped for at least. */
const MIN_DROP_M = 5;
/** How far ribs stand out, as a share of the height of the face, and at least in metres. */
const DEPTH_SHARE = 0.16;
const MIN_DEPTH_M = 1.8;
/** Over this length a face fades out at its ends, or over 40 % of a short one. */
const TAPER_M = 30;
/** The crest reaches back this far into the ground above. */
const BACK_M = 7;
/** Cells of the mask of open ground. */
const OPEN_CELL_M = 5;
/** Steeper rock takes the colour of this slope, as in the ground, which has no overhangs. */
const MAX_COLOR_SLOPE = 75;

/**
 * Rows of a face between crest and foot: their place as a share of the reach, and how far the wall stands out there, evenly
 * (`base`) and on ribs (`rib`), as shares of the depth. The step from the second to the third row makes a ledge.
 */
const ROWS = [
    { at: 0, base: 0.35, rib: 0.9 },
    { at: 0.12, base: 0.7, rib: 1 },
    { at: 0.42, base: 0.25, rib: 0.9 },
    { at: 0.55, base: 0.75, rib: 0.8 },
] as const;
/** Random shift of the inner rows, as a share of the reach. */
const ROW_JITTER = 0.14;

type Corner = readonly [number, number, number];

/** A place on the cliff line, with the extent of the face across it in metres to the lower side. */
interface Station {
    p: Point2;
    /** Unit vector to the lower side. */
    down: Point2;
    top: number;
    foot: number;
}

/**
 * Cliffs (FR-FEAT-012, ADR-0051) as sculpted low-poly rock faces on the terrain. OSM maps the top edge, with the lower
 * side to the right of the line direction, but no height: a face reaches down as far as the terrain is steep. Ribs and
 * chimneys alternate about every `ribWidth`, with a ledge in between; they are invented, not surveyed. At its ends a face
 * sinks into the ground. Faces leave the open ground of `clearings` free (runs, roads, buildings, water).
 */
export function buildCliffFaces(
    cliffs: readonly Cliff[],
    model: TerrainModel,
    style: CliffStyle,
    ground: GroundStyle,
    clearings: readonly ForestAisle[] = []
): SolidMesh {
    const projection = new LocalProjection(model.origin);
    const lines = joinContinuing(cliffs.map((cliff) => withoutRepeats(project(cliff.line, projection))))
        .flatMap((line) => clipToBounds(line, model.bounds))
        .map(withoutRepeats)
        .filter((line) => line.length >= 2);
    const builder = new SolidBuilder();
    if (lines.length === 0) return builder.build();

    const isOpen = openGround(model, clearings);
    const colorAt = rockColors(ground);
    // ribs finer than the terrain would look like a pattern on it
    const cell = (model.bounds.max.x - model.bounds.min.x) / Math.max(model.width - 1, 1);
    const ribWidth = Math.min(Math.max(style.ribWidth, cell), 2 * style.ribWidth);
    for (const line of lines) {
        for (const { stations, closed } of facesAlong(line, model, style, ribWidth, isOpen)) {
            addFace(builder, stations, closed, model, style, colorAt);
        }
    }
    return builder.build();
}

/** Whether a place is kept free of rock. */
function openGround(model: TerrainModel, clearings: readonly ForestAisle[]): (x: number, z: number) => boolean {
    if (clearings.length === 0) return () => false;
    const mask = new MaskGrid(model.bounds, OPEN_CELL_M);
    const values = mask.layer(1);
    for (const clearing of clearings) {
        if (clearing.type === 'area') mask.fill(values, clearing.rings, 0);
        else mask.clearAround(values, clearing.line, clearing.halfWidthM + mask.cellSize / 2, clearing.closed);
    }
    return (x, z) => {
        const i = Math.round((x - mask.min.x) / mask.dx);
        const j = Math.round((z - mask.min.z) / mask.dz);
        return i >= 0 && j >= 0 && i < mask.nx && j < mask.nz && values[j * mask.nx + i]! < ISO;
    };
}

/** The faces along a line: one, or several where open ground interrupts it. */
function facesAlong(
    line: readonly Point2[],
    model: TerrainModel,
    style: CliffStyle,
    ribWidth: number,
    isOpen: (x: number, z: number) => boolean
): { stations: Station[]; closed: boolean }[] {
    const ring = line.length > 3 && samePoint(line[0]!, line.at(-1)!);
    const points = unevenly(line, ribWidth);
    if (ring) points.pop();
    const count = points.length;
    const pointAt = (k: number): Point2 => points[ring ? (k + count) % count : Math.min(Math.max(k, 0), count - 1)]!;
    const stations = points.map((p, k): Station | undefined => {
        const a = pointAt(k - 1);
        const b = pointAt(k + 1);
        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        // x east, z south: turning the direction (dx, dz) clockwise on the map gives the lower side (-dz, dx)
        const down = { x: -(b.z - a.z) / length, z: (b.x - a.x) / length };
        const extent = extentAcross(p, down, model, style.maxReach, isOpen);
        return extent && { p, down, ...extent };
    });

    const faces: Station[][] = [];
    let face: Station[] = [];
    let interrupted = false;
    stations.forEach((station, k) => {
        const before = stations[k - 1];
        if (!station || (before && isInterrupted(before, station, isOpen))) {
            interrupted = true;
            if (face.length > 0) faces.push(face);
            face = [];
        }
        if (station) face.push(station);
    });
    if (face.length > 0) faces.push(face);
    const closed = ring && !interrupted && count > 3 && !isInterrupted(stations.at(-1)!, stations[0]!, isOpen);
    return faces.filter((one) => one.length >= 3).map((one) => ({ stations: untangled(smoothed(one, closed), closed), closed }));
}

/** Points along the line about every `spacing`, at uneven distances, with both ends. */
function unevenly(line: readonly Point2[], spacing: number): Point2[] {
    const lengths = line.slice(1).map((b, k) => Math.hypot(b.x - line[k]!.x, b.z - line[k]!.z));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const steps = Math.max(2, Math.round(total / spacing));
    const seedX = Math.round(line[0]!.x);
    const seedZ = Math.round(line[0]!.z);
    const points: Point2[] = [];
    let segment = 0;
    let passed = 0;
    for (let k = 0; k <= steps; k++) {
        const jitter = k === 0 || k === steps ? 0 : (gridHash(seedX, seedZ, k) - 0.5) * 0.6;
        const distance = ((k + jitter) / steps) * total;
        while (segment + 1 < lengths.length && distance > passed + lengths[segment]!) passed += lengths[segment++]!;
        const a = line[segment]!;
        const b = line[segment + 1]!;
        const t = Math.min((distance - passed) / lengths[segment]!, 1);
        points.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    return points;
}

/** Where the steep ground across the line starts and ends; `undefined` if open ground leaves no room. */
function extentAcross(
    p: Point2,
    down: Point2,
    model: TerrainModel,
    maxReach: number,
    isOpen: (x: number, z: number) => boolean
): Pick<Station, 'top' | 'foot'> | undefined {
    const elevation = (d: number): number => terrainHeightAt(model, p.x + down.x * d, p.z + down.z * d) / model.verticalExaggeration;
    const isSteep = (d: number, step: number): boolean => elevation(d) - elevation(d + step) >= STEEP * step;
    let top = -SEARCH_ABOVE_M;
    while (top <= SEARCH_BELOW_M && !isSteep(top, PROBE_M)) top += PROBE_M;
    if (top > SEARCH_BELOW_M) top = 0;
    let foot = top;
    // a single flatter step is a ledge, not the foot
    while (foot < top + maxReach && (isSteep(foot, PROBE_M) || isSteep(foot, 2 * PROBE_M))) foot += PROBE_M;
    foot = Math.max(foot, top + MIN_REACH_M);

    const isOpenAt = (d: number): boolean => isOpen(p.x + down.x * d, p.z + down.z * d);
    if (isOpenAt(top - BACK_M)) return undefined;
    for (let d = top; d <= foot + PROBE_M; d += PROBE_M) {
        if (isOpenAt(d)) foot = Math.min(foot, d - PROBE_M);
    }
    return foot - top >= MIN_FREE_M ? { top, foot } : undefined;
}

/** Whether open ground lies between two neighbouring stations. */
function isInterrupted(a: Station, b: Station, isOpen: (x: number, z: number) => boolean): boolean {
    const steps = Math.ceil(Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z) / OPEN_CELL_M);
    for (let k = 1; k < steps; k++) {
        const t = k / steps;
        for (const share of [0, 0.5, 1]) {
            const from = across(a, a.top + (a.foot - a.top) * share);
            const to = across(b, b.top + (b.foot - b.top) * share);
            if (isOpen(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t)) return true;
        }
    }
    return false;
}

const across = ({ p, down }: Station, d: number): Point2 => ({ x: p.x + down.x * d, z: p.z + down.z * d });

/** Evens out crest and foot between neighbours; the foot never moves further down, where open ground may lie. */
function smoothed(stations: readonly Station[], closed: boolean): Station[] {
    const count = stations.length;
    return stations.map((station, k) => {
        const near = [k - 1, k, k + 1].filter((n) => closed || (n >= 0 && n < count)).map((n) => stations[(n + count) % count]!);
        const mean = (key: 'top' | 'foot'): number => near.reduce((sum, other) => sum + other[key], 0) / near.length;
        const foot = Math.min(mean('foot'), station.foot);
        return { ...station, top: Math.min(mean('top'), foot - MIN_FREE_M), foot };
    });
}

/** Shortens the face inside tight bends, where the lines down to the foot would cross. */
function untangled(stations: readonly Station[], closed: boolean): Station[] {
    const result = stations.map((station) => ({ ...station }));
    for (let k = closed ? 0 : 1; k < result.length; k++) {
        const a = result.at(k - 1)!;
        const b = result[k]!;
        const along = { x: b.p.x - a.p.x, z: b.p.z - a.p.z };
        const crosses = (): boolean => {
            const from = across(a, a.foot);
            const to = across(b, b.foot);
            return (to.x - from.x) * along.x + (to.z - from.z) * along.z <= 0;
        };
        for (let tries = 0; tries < 8 && crosses(); tries++) {
            for (const station of [a, b]) station.foot = Math.max(station.top + 1, station.top + (station.foot - station.top) * 0.7);
        }
    }
    return result;
}

function addFace(
    builder: SolidBuilder,
    stations: readonly Station[],
    closed: boolean,
    model: TerrainModel,
    style: CliffStyle,
    colorAt: ReturnType<typeof rockColors>
): void {
    const distances = [0];
    for (let k = 1; k < stations.length; k++) {
        const [a, b] = [stations[k - 1]!.p, stations[k]!.p];
        distances.push(distances[k - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
    }
    const length = distances.at(-1)!;
    const taperLength = Math.min(TAPER_M, 0.4 * length);
    const columns = stations.map((station, k) => {
        const taper = closed ? 1 : Math.min(1, Math.min(distances[k]!, length - distances[k]!) / taperLength);
        return column(station, k, taper, model, style);
    });
    if (closed) columns.push(columns[0]!);
    for (let k = 0; k + 1 < columns.length; k++) {
        const left = columns[k]!;
        const right = columns[k + 1]!;
        for (let r = 0; r + 1 < left.length; r++) {
            const [a, b, c, d] = [left[r]!, left[r + 1]!, right[r + 1]!, right[r]!];
            // the diagonals change at random, so that the facets do not all lean the same way
            if (gridHash(Math.round(a[0]), Math.round(a[2]), r) < 0.5) {
                addFacet(builder, a, b, c, model, colorAt);
                addFacet(builder, a, c, d, model, colorAt);
            } else {
                addFacet(builder, a, b, d, model, colorAt);
                addFacet(builder, b, c, d, model, colorAt);
            }
        }
    }
}

/** The corners of a face across one station, from the ground behind the crest down to the foot. */
function column(station: Station, index: number, taper: number, model: TerrainModel, style: CliffStyle): Corner[] {
    const { p, down, top } = station;
    const { verticalExaggeration } = model;
    const reach = (station.foot - top) * (0.35 + 0.65 * taper);
    const at = (d: number, lift: number, push = 0): Corner => {
        const y = terrainHeightAt(model, p.x + down.x * d, p.z + down.z * d) + lift * verticalExaggeration;
        return [p.x + down.x * (d + push), y, p.z + down.z * (d + push)];
    };
    const random = (seed: number): number => gridHash(Math.round(p.x), Math.round(p.z), seed);
    const drop = Math.max((at(top, 0)[1] - at(top + reach, 0)[1]) / verticalExaggeration, MIN_DROP_M);
    const depth = Math.min(Math.max(drop * DEPTH_SHARE, MIN_DEPTH_M), style.maxDepth) * taper;
    // ribs and chimneys alternate along the wall
    const rib = Math.max((index % 2 ? 0.6 : -0.1) + 0.5 * random(1), 0);
    const inner = ROWS.map(({ at: share, base, rib: ribShare }, r): Corner => {
        const d = reach * (share + (r === 0 ? 0 : (random(10 + r) - 0.5) * ROW_JITTER));
        const out = depth * (base + ribShare * rib);
        const push = r === 0 ? 0 : Math.min(0.7 * out, reach - d);
        // the ends sink into the ground
        return at(top + d, 0.75 * out - 1.2 * (1 - taper), push);
    });
    return [at(top - 2 - (BACK_M - 2) * taper, -1), ...inner, at(top + reach, -1.5)];
}

function addFacet(
    builder: SolidBuilder,
    a: Corner,
    b: Corner,
    c: Corner,
    { verticalExaggeration }: TerrainModel,
    colorAt: ReturnType<typeof rockColors>
): void {
    const u: Vec3 = { x: b[0] - a[0], y: (b[1] - a[1]) / verticalExaggeration, z: b[2] - a[2] };
    const v: Vec3 = { x: c[0] - a[0], y: (c[1] - a[1]) / verticalExaggeration, z: c[2] - a[2] };
    const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    const length = Math.hypot(normal.x, normal.y, normal.z);
    if (length < 1e-3) return;
    const slope = (Math.acos(Math.min(Math.max(normal.y / length, -1), 1)) * 180) / Math.PI;
    const elevationM = (a[1] + b[1] + c[1]) / 3 / verticalExaggeration;
    builder.addTriangle(a, b, c, colorAt((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3, elevationM, Math.min(slope, MAX_COLOR_SLOPE)));
}

/** Joins lines where one ends at the start of another (OSM splits long cliffs), so that their bends are closed too. */
function joinContinuing(lines: readonly Point2[][]): Point2[][] {
    const key = (p: Point2): string => `${p.x},${p.z}`;
    const remaining = new Set(lines.filter((line) => line.length >= 2));
    const byStart = new Map<string, Point2[][]>();
    for (const line of remaining) byStart.set(key(line[0]!), [...(byStart.get(key(line[0]!)) ?? []), line]);
    const ends = new Set([...remaining].filter((line) => !samePoint(line[0]!, line.at(-1)!)).map((line) => key(line.at(-1)!)));
    const take = (line: Point2[]): void => {
        remaining.delete(line);
        byStart.set(
            key(line[0]!),
            byStart.get(key(line[0]!))!.filter((l) => l !== line)
        );
    };
    const result: Point2[][] = [];
    // start chains at lines nothing leads into, then pick up what is left (rings)
    const starts = [...remaining].filter((line) => !ends.has(key(line[0]!)));
    for (const start of [...starts, ...remaining]) {
        if (!remaining.has(start)) continue;
        take(start);
        const joined = [...start];
        for (;;) {
            if (joined.length > 2 && samePoint(joined.at(-1)!, joined[0]!)) break;
            const next = byStart.get(key(joined.at(-1)!))?.[0];
            if (!next) break;
            take(next);
            joined.push(...next.slice(1));
        }
        result.push(joined);
    }
    return result;
}

function samePoint(a: Point2, b: Point2): boolean {
    return Math.hypot(a.x - b.x, a.z - b.z) < 1e-6;
}
