import type { Vec3 } from './geo';
import { LocalProjection } from './local-projection';
import { DEFAULT_RENDERING_STYLE, type LiftStyle } from './rendering-style';
import { type SkiFeature, type SkiLift, type SkiLine, isAerialLift } from './ski-feature';
import { type HexColor, hexToRgb } from './ski-feature-style';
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
}

/** Draped lines are sampled several times per grid cell so they follow the surface. */
const SAMPLES_PER_CELL = 3;

/** Point in the x/z plane of the local frame. */
export interface Point2 {
    x: number;
    z: number;
}

/**
 * Turns lifts into line segments on the terrain (FR-FEAT-002): surface lifts follow the surface, aerial lifts
 * span straight cables between their nodes, with a pylon at each node. Parts outside the terrain are cut off.
 * Runs are built separately (see `buildPistes`).
 */
export function buildFeatureLayers(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: LiftStyle = DEFAULT_RENDERING_STYLE.lifts
): FeatureLayer[] {
    const { color, surfaceOffset, cableHeight } = style;
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const lifts = new SegmentBuilder(style.lineWidth);

    for (const lift of features.filter((feature): feature is SkiLift => feature.kind === 'lift')) {
        const aerial = isAerialLift(lift);
        for (const line of lift.lines) {
            for (const piece of clipToBounds(project(line, projection), model.bounds)) {
                if (aerial) {
                    addCable(lifts, piece, color, groundY, cableHeight);
                } else {
                    lifts.addPolyline(
                        densify(piece, spacing).map((p) => ({ x: p.x, y: groundY(p) + surfaceOffset, z: p.z })),
                        color
                    );
                }
            }
        }
    }
    return [lifts.build()];
}

function addCable(builder: SegmentBuilder, piece: Point2[], color: HexColor, groundY: (p: Point2) => number, cableHeight: number): void {
    const cable = piece.map((p) => ({ x: p.x, y: groundY(p) + cableHeight, z: p.z }));
    builder.addPolyline(cable, color);
    for (const top of cable) builder.addSegment({ ...top, y: top.y - cableHeight }, top, color);
}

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

/** Splits a polyline into the pieces inside the x/z rectangle of `bounds` (Liang–Barsky per segment). */
export function clipToBounds(points: readonly Point2[], bounds: { min: Vec3; max: Vec3 }): Point2[][] {
    const pieces: Point2[][] = [];
    let current: Point2[] | undefined;
    for (let i = 1; i < points.length; i++) {
        const clipped = clipSegment(points[i - 1]!, points[i]!, bounds);
        if (!clipped) {
            current = undefined;
            continue;
        }
        const [start, end, endsInside] = clipped;
        if (!current) {
            current = [start];
            pieces.push(current);
        }
        current.push(end);
        if (!endsInside) current = undefined;
    }
    return pieces;
}

function clipSegment(a: Point2, b: Point2, { min, max }: { min: Vec3; max: Vec3 }): [Point2, Point2, boolean] | undefined {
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
    const at = (t: number): Point2 => ({ x: a.x + dx * t, z: a.z + dz * t });
    return [at(t0), at(t1), t1 === 1];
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
