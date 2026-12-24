import type { GeoPoint, Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { LocalProjection } from './local-projection';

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

const lerp2 = (a: Point2, b: Point2, t: number): Point2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => ({ ...lerp2(a, b, t), y: a.y + (b.y - a.y) * t });

export function project(line: readonly GeoPoint[], projection: LocalProjection): Point2[] {
    return line.map((point) => {
        const { x, z } = projection.toLocal(point, 0);
        return { x, z };
    });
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

export function clipPolyline<T extends Point2>(
    points: readonly T[],
    bounds: { min: Vec3; max: Vec3 },
    lerp: (a: T, b: T, t: number) => T
): T[][] {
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
