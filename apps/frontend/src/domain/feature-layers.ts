import { cableProfile } from './cable-profile';
import type { Vec3 } from './geo';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { DEFAULT_RENDERING_STYLE, type LiftStyle } from './rendering-style';
import { type SkiFeature, type SkiLift, type SkiLine, isAerialLift, isUndergroundLift } from './ski-feature';
import { type HexColor, hexToRgb } from './ski-feature-style';
import { SolidBuilder } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Line segments of one width and opacity, ready for the renderer. */
export interface FeatureLayer {
    /** Line width in CSS pixels, independent of the zoom. */
    width: number;
    /** 0–1. */
    opacity: number;
    /** Start and end point of every segment, xyz in the local frame of the terrain. */
    positions: Float32Array;
    /** sRGB colour of every point, rgb in 0–1. */
    colors: Float32Array;
    /** Hidden while the camera is farther than this from its target (metres), e.g. zoomed out to an overview. */
    maxViewDistance?: number;
}

/** Draped lines are sampled several times per grid cell so they follow the surface. */
const SAMPLES_PER_CELL = 3;
/** Pylons reach this far below the ground so that they do not float on slopes. */
const PYLON_FOUNDATION_M = 1;
/** Crossbars are this much longer than the distance between the two cables. */
const CROSSBAR_OVERHANG = 1.1;

/** Point in the x/z plane of the local frame. */
export interface Point2 {
    x: number;
    z: number;
}

/** Lift lines and the pylons of aerial lifts. */
export interface LiftGeometry {
    lines: FeatureLayer;
    pylons: SolidMesh;
}

/**
 * Turns lifts into geometry on the terrain (FR-FEAT-002): surface lifts follow the surface, dashed where they run through
 * a tunnel (map convention, like runs), aerial lifts span
 * two parallel straight cables, one per direction of travel, between their nodes. Every inner node of an aerial lift
 * is taken as a pylon, a mast with a crossbar carrying both cables, whose height follows from `cableProfile`. Parts
 * outside the terrain are cut off. Runs are built separately (see `buildPistes`).
 */
export function buildLifts(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: LiftStyle = DEFAULT_RENDERING_STYLE.lifts
): LiftGeometry {
    const { color, surfaceOffset } = style;
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const lifts = new SegmentBuilder(style.lineWidth);
    const pylons = new SolidBuilder();

    for (const lift of features.filter((feature): feature is SkiLift => feature.kind === 'lift')) {
        const aerial = isAerialLift(lift);
        for (const line of lift.lines) {
            const points = project(line, projection);
            if (aerial) {
                addCable(lifts, pylons, points, model, style, spacing);
                continue;
            }
            for (const piece of clipToBounds(points, model.bounds)) {
                for (const part of isUndergroundLift(lift) ? dashes(piece, style.tunnelDashM) : [piece]) {
                    lifts.addPolyline(
                        densify(part, spacing).map((p) => ({ x: p.x, y: groundY(p) + surfaceOffset, z: p.z })),
                        color
                    );
                }
            }
        }
    }
    return { lines: lifts.build(), pylons: pylons.build() };
}

/** The dashes of a dashed polyline: pieces of `dashM`, separated by gaps of the same length, starting with a dash. */
export function dashes(points: readonly Point2[], dashM: number): Point2[][] {
    const result: Point2[][] = [];
    if (points.length < 2) return result;
    let inDash = true;
    // length left of the current dash or gap
    let left = dashM;
    let current: Point2[] = [points[0]!];
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        let t = 0;
        while (length - t > left) {
            t += left;
            const p = { x: a.x + ((b.x - a.x) * t) / length, z: a.z + ((b.z - a.z) * t) / length };
            if (inDash) {
                current.push(p);
                result.push(current);
            }
            current = [p];
            inDash = !inDash;
            left = dashM;
        }
        left -= length - t;
        if (inDash) current.push(b);
    }
    if (inDash && current.length > 1) result.push(current);
    return result;
}

/** The cable is profiled on the whole line, so that cutting the terrain does not change the pylons inside. */
function addCable(
    lines: SegmentBuilder,
    pylons: SolidBuilder,
    points: Point2[],
    model: TerrainModel,
    style: LiftStyle,
    spacing: number
): void {
    if (points.length < 2) return;
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const tops = cableProfile(points, groundY, {
        stationHeight: style.cableHeight,
        minPylonHeight: style.pylonMinHeight,
        maxPylonHeight: style.pylonMaxHeight,
        clearance: style.cableClearance,
        spacing,
    });
    const last = points.length - 1;
    const directions = cableDirections(points);
    for (const piece of cableLines(points, tops, style.cableSpacing, model)) lines.addPolyline(piece, style.color);

    const { min, max } = model.bounds;
    for (let i = 1; i < last; i++) {
        const p = points[i]!;
        if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
        const along = directions[i]!;
        const top = tops[i]!;
        const width = style.pylonWidth;
        pylons.addBox(p, along, width, width, groundY(p) - PYLON_FOUNDATION_M, top, style.color);
        pylons.addBox(p, along, width, style.cableSpacing * CROSSBAR_OVERHANG, top - width, top, style.color);
    }
}

/**
 * Outlines of the pylons of an aerial lift (as built by `buildLifts`): the mast from the ground to the cables and the
 * crossbar under them, as lines in the local frame; pylons outside the terrain are left out.
 */
export function pylonLines(points: readonly Point2[], tops: readonly number[], spacing: number, model: TerrainModel): Vec3[][] {
    const directions = cableDirections(points);
    const { min, max } = model.bounds;
    const lines: Vec3[][] = [];
    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i]!;
        if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
        const top = tops[i]!;
        const half = (spacing * CROSSBAR_OVERHANG) / 2;
        const across = { x: -directions[i]!.z, z: directions[i]!.x };
        lines.push([
            { x: p.x, y: terrainHeightAt(model, p.x, p.z), z: p.z },
            { x: p.x, y: top, z: p.z },
        ]);
        lines.push([
            { x: p.x - across.x * half, y: top, z: p.z - across.z * half },
            { x: p.x + across.x * half, y: top, z: p.z + across.z * half },
        ]);
    }
    return lines;
}

/** Direction of an aerial lift at every node: halfway between the spans before and after it. */
function cableDirections(points: readonly Point2[]): Point2[] {
    const last = points.length - 1;
    return points.map((p, i) =>
        i === 0 ? bisector(p, p, points[1]!) : i === last ? bisector(points[i - 1]!, p, p) : bisector(points[i - 1]!, p, points[i + 1]!)
    );
}

/**
 * The two cables of an aerial lift, one per direction of travel, half `spacing` to either side of the line at the
 * heights `tops` (see `cableProfile`); clipped to the terrain.
 */
export function cableLines(points: readonly Point2[], tops: readonly number[], spacing: number, model: TerrainModel): Vec3[][] {
    const directions = cableDirections(points);
    return [-0.5, 0.5].flatMap((side) => {
        const offset = side * spacing;
        const cable = points.map((p, i) => ({ x: p.x - directions[i]!.z * offset, y: tops[i]!, z: p.z + directions[i]!.x * offset }));
        return clipPolyline(cable, model.bounds, lerp3);
    });
}

/** Unit vector halfway between the directions of the spans before and after `p`. */
function bisector(before: Point2, p: Point2, after: Point2): Point2 {
    const unit = (a: Point2, b: Point2): Point2 => {
        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
    };
    const [u, v] = [unit(before, p), unit(p, after)];
    const sum = { x: u.x + v.x, z: u.z + v.z };
    const length = Math.hypot(sum.x, sum.z);
    return length > 1e-9 ? { x: sum.x / length, z: sum.z / length } : u;
}

const lerp2 = (a: Point2, b: Point2, t: number): Point2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({ ...lerp2(a, b, t), y: a.y + (b.y - a.y) * t });

export function project(line: SkiLine, projection: LocalProjection): Point2[] {
    return line.map((point) => {
        const { x, z } = projection.toLocal(point, 0);
        return { x, z };
    });
}

/** Distance between points of lines draped on the surface: a fraction of a grid cell. */
export function sampleSpacing(model: TerrainModel): number {
    const { min, max } = model.bounds;
    const cellX = (max.x - min.x) / Math.max(model.width - 1, 1);
    const cellZ = (max.z - min.z) / Math.max(model.height - 1, 1);
    return Math.max(Math.min(cellX, cellZ), 1) / SAMPLES_PER_CELL;
}

/** Inserts points so that no segment is longer than `spacing`. */
export function densify(points: readonly Point2[], spacing: number): Point2[] {
    const result: Point2[] = points.slice(0, 1);
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const steps = Math.max(Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / spacing), 1);
        for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        }
    }
    return result;
}

/** The line without points that repeat the one before. */
export function withoutRepeats(line: readonly Point2[]): Point2[] {
    return line.filter((p, i) => {
        const before = line[i - 1];
        return before === undefined || before.x !== p.x || before.z !== p.z;
    });
}

/** Whether a point lies in the x/z rectangle of `bounds`. */
export function isWithinBounds(p: Point2, { min, max }: { min: Vec3; max: Vec3 }): boolean {
    return p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z;
}

/** Splits a polyline into the pieces inside the x/z rectangle of `bounds` (Liang–Barsky per segment). */
export function clipToBounds(points: readonly Point2[], bounds: { min: Vec3; max: Vec3 }): Point2[][] {
    return clipPolyline(points, bounds, lerp2);
}

function clipPolyline<T extends Point2>(points: readonly T[], bounds: { min: Vec3; max: Vec3 }, lerp: (a: T, b: T, t: number) => T): T[][] {
    const pieces: T[][] = [];
    let current: T[] | undefined;
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const clipped = clipSegment(a, b, bounds);
        if (!clipped) {
            current = undefined;
            continue;
        }
        const [t0, t1] = clipped;
        const [start, end] = [lerp(a, b, t0), lerp(a, b, t1)];
        if (!current) {
            current = [start];
            pieces.push(current);
        }
        current.push(end);
        if (t1 !== 1) current = undefined;
    }
    return pieces;
}

/** Parameters of the part of the segment inside the bounds, if any. */
function clipSegment(a: Point2, b: Point2, { min, max }: { min: Vec3; max: Vec3 }): [number, number] | undefined {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    let t0 = 0;
    let t1 = 1;
    const edges: [number, number][] = [
        [-dx, a.x - min.x],
        [dx, max.x - a.x],
        [-dz, a.z - min.z],
        [dz, max.z - a.z],
    ];
    for (const [p, q] of edges) {
        if (p === 0) {
            if (q < 0) return undefined;
            continue;
        }
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
        if (t0 > t1) return undefined;
    }
    return [t0, t1];
}

export class SegmentBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];

    constructor(
        private readonly width: number,
        private readonly opacity = 1
    ) {}

    addPolyline(points: readonly Vec3[], color: HexColor): void {
        for (let i = 1; i < points.length; i++) this.addSegment(points[i - 1]!, points[i]!, color);
    }

    addSegment(a: Vec3, b: Vec3, color: HexColor): void {
        const rgb = hexToRgb(color);
        this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
        this.colors.push(...rgb, ...rgb);
    }

    build(): FeatureLayer {
        return {
            width: this.width,
            opacity: this.opacity,
            positions: Float32Array.from(this.positions),
            colors: Float32Array.from(this.colors),
        };
    }
}
