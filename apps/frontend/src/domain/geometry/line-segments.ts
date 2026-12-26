import { type HexColor, hexToRgb } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';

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
    /** Lies on the terrain, like the surfaces: drawn over what is only a little nearer to the camera at its place. */
    onTerrain?: boolean;
}

/**
 * Draped lines have a point every few metres; those on one plane of the terrain say nothing new. Dropped points lie at
 * most this far from the line, in metres.
 */
const STRAIGHT_LINE_TOLERANCE_M = 0.02;

export class SegmentBuilder {
    private readonly positions: number[] = [];
    private readonly colors: number[] = [];

    constructor(
        private readonly width: number,
        private readonly opacity = 1,
        private readonly options: Pick<FeatureLayer, 'onTerrain'> = {}
    ) {}

    addPolyline(points: readonly Vec3[], color: HexColor): void {
        if (points.length < 2) return;
        const corners = withoutStraightPoints(points, STRAIGHT_LINE_TOLERANCE_M);
        for (let i = 1; i < corners.length; i++) this.addSegment(corners[i - 1]!, corners[i]!, color);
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
            ...this.options,
            positions: Float32Array.from(this.positions),
            colors: Float32Array.from(this.colors),
        };
    }
}

/**
 * Douglas–Peucker in space: the points of the line needed so that no dropped one lies farther than `toleranceM` from
 * it; both ends are kept.
 */
function withoutStraightPoints(points: readonly Vec3[], toleranceM: number): Vec3[] {
    const keep = new Uint8Array(points.length);
    const pending: [number, number][] = [[0, points.length - 1]];
    for (let range = pending.pop(); range; range = pending.pop()) {
        const [first, last] = range;
        keep[first] = 1;
        keep[last] = 1;
        let farthest = -1;
        let farthestSquared = toleranceM ** 2;
        for (let i = first + 1; i < last; i++) {
            const squared = squaredDistanceToSegment(points[i]!, points[first]!, points[last]!);
            if (squared > farthestSquared) {
                farthest = i;
                farthestSquared = squared;
            }
        }
        if (farthest > 0) pending.push([first, farthest], [farthest, last]);
    }
    return points.filter((_, i) => keep[i] === 1);
}

function squaredDistanceToSegment(p: Vec3, a: Vec3, b: Vec3): number {
    const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const [px, py, pz] = [p.x - a.x, p.y - a.y, p.z - a.z];
    const lengthSquared = dx * dx + dy * dy + dz * dz;
    const t = lengthSquared > 0 ? Math.min(Math.max((px * dx + py * dy + pz * dz) / lengthSquared, 0), 1) : 0;
    return (px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2;
}
