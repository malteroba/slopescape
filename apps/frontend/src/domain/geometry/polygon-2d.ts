import type { Point2 } from '@/domain/shared/point';

/** Plane geometry on local x/z metres (x east, z south): rings, polygons with holes, segments. */

/** A polygon with holes and its bounding box. */
export interface Region {
    outer: Point2[];
    holes: Point2[][];
    min: Point2;
    max: Point2;
}

/** A `Region` from its rings, with the bounding box of the outer ring. */
export function region(outer: Point2[], holes: Point2[][] = []): Region {
    const xs = outer.map((p) => p.x);
    const zs = outer.map((p) => p.z);
    return { outer, holes, min: { x: Math.min(...xs), z: Math.min(...zs) }, max: { x: Math.max(...xs), z: Math.max(...zs) } };
}

/**
 * Twice the signed area in the x/z plane; negative when the ring runs counter-clockwise seen from above
 * (+y looking down, x east, z south).
 */
export function signedArea(ring: readonly Point2[]): number {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        sum += a.x * b.z - b.x * a.z;
    }
    return sum;
}

/** Area of a ring (open or closed), in square metres. */
export function ringArea(ring: readonly Point2[]): number {
    return Math.abs(signedArea(ring)) / 2;
}

/** Even-odd point-in-ring test (open or closed ring). */
export function pointInRing(p: Point2, ring: readonly Point2[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
}

/** Whether `p` lies in the region: inside its outer ring and in none of its holes. */
export function pointInRegion(p: Point2, r: Region): boolean {
    if (p.x < r.min.x || p.x > r.max.x || p.z < r.min.z || p.z > r.max.z) return false;
    return pointInRing(p, r.outer) && !r.holes.some((hole) => pointInRing(p, hole));
}

/** Distance from `p` to the segment a→b. */
export function distanceToSegment(p: Point2, a: Point2, b: Point2): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length2 = dx * dx + dz * dz;
    const t = length2 > 0 ? Math.min(Math.max(((p.x - a.x) * dx + (p.z - a.z) * dz) / length2, 0), 1) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

/** Where p1→p2 crosses q1→q2, as a fraction along p1→p2 (ends included). */
export function crossingParameter(p1: Point2, p2: Point2, q1: Point2, q2: Point2): number | undefined {
    const rx = p2.x - p1.x;
    const rz = p2.z - p1.z;
    const sx = q2.x - q1.x;
    const sz = q2.z - q1.z;
    const denominator = rx * sz - rz * sx;
    if (Math.abs(denominator) < 1e-12) return undefined;
    const t = ((q1.x - p1.x) * sz - (q1.z - p1.z) * sx) / denominator;
    const u = ((q1.x - p1.x) * rz - (q1.z - p1.z) * rx) / denominator;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}

/** Intersection point of the segments p1→p2 and q1→q2, if they cross. */
export function segmentCrossing(p1: Point2, p2: Point2, q1: Point2, q2: Point2): Point2 | undefined {
    const rx = p2.x - p1.x;
    const rz = p2.z - p1.z;
    const sx = q2.x - q1.x;
    const sz = q2.z - q1.z;
    const denominator = rx * sz - rz * sx;
    if (Math.abs(denominator) < 1e-12) return undefined;
    const t = ((q1.x - p1.x) * sz - (q1.z - p1.z) * sx) / denominator;
    const u = ((q1.x - p1.x) * rz - (q1.z - p1.z) * rx) / denominator;
    if (t <= 1e-9 || t >= 1 - 1e-9 || u <= 1e-9 || u >= 1 - 1e-9) return undefined;
    return { x: p1.x + rx * t, z: p1.z + rz * t };
}

/**
 * The parts of the polyline not covered by any of `regions`: split at every crossing with their borders and tested at
 * the middle of each piece; a piece within `borderTolerance` of a region's border counts as covered too (e.g. the
 * shared edge of two neighbouring areas).
 */
export function outsideRegions(polyline: readonly Point2[], regions: readonly Region[], borderTolerance = 0): Point2[][] {
    const box = region([...polyline]);
    const near = regions.filter((r) => overlaps(r, box, borderTolerance));
    if (near.length === 0) return polyline.length > 1 ? [[...polyline]] : [];
    const parts: Point2[][] = [];
    let current: Point2[] = [];
    for (let i = 0; i + 1 < polyline.length; i++) {
        const a = polyline[i]!;
        const b = polyline[i + 1]!;
        const minX = Math.min(a.x, b.x);
        const maxX = Math.max(a.x, b.x);
        const minZ = Math.min(a.z, b.z);
        const maxZ = Math.max(a.z, b.z);
        const candidates = near.filter(
            (r) =>
                r.min.x - borderTolerance <= maxX &&
                r.max.x + borderTolerance >= minX &&
                r.min.z - borderTolerance <= maxZ &&
                r.max.z + borderTolerance >= minZ
        );
        const cuts = [0, 1];
        for (const r of candidates) {
            for (const ring of [r.outer, ...r.holes]) {
                for (let k = 0; k < ring.length; k++) {
                    const q1 = ring[k]!;
                    const q2 = ring[(k + 1) % ring.length]!;
                    // cheap rejection by the boxes of both segments
                    if (
                        Math.max(q1.x, q2.x) < minX ||
                        Math.min(q1.x, q2.x) > maxX ||
                        Math.max(q1.z, q2.z) < minZ ||
                        Math.min(q1.z, q2.z) > maxZ
                    )
                        continue;
                    const t = crossingParameter(a, b, q1, q2);
                    if (t !== undefined) cuts.push(t);
                }
            }
        }
        cuts.sort((x, y) => x - y);
        const at = (t: number): Point2 => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        for (let c = 0; c + 1 < cuts.length; c++) {
            if (cuts[c + 1]! - cuts[c]! < 1e-9) continue;
            const middle = at((cuts[c]! + cuts[c + 1]!) / 2);
            const covered = candidates.some((r) => covers(r, middle, borderTolerance));
            if (!covered) {
                if (current.length === 0) current.push(at(cuts[c]!));
                current.push(at(cuts[c + 1]!));
            } else if (current.length > 0) {
                parts.push(current);
                current = [];
            }
        }
    }
    if (current.length > 1) parts.push(current);
    return parts;
}

function overlaps(r: Region, box: Region, margin: number): boolean {
    return r.min.x - margin <= box.max.x && r.max.x + margin >= box.min.x && r.min.z - margin <= box.max.z && r.max.z + margin >= box.min.z;
}

function covers(r: Region, p: Point2, borderTolerance: number): boolean {
    const t = borderTolerance;
    if (p.x < r.min.x - t || p.x > r.max.x + t || p.z < r.min.z - t || p.z > r.max.z + t) return false;
    if (pointInRing(p, r.outer) && !r.holes.some((hole) => pointInRing(p, hole))) return true;
    if (t <= 0) return false;
    return [r.outer, ...r.holes].some((ring) =>
        ring.some((q, k) => {
            const q2 = ring[(k + 1) % ring.length]!;
            if (
                Math.min(q.x, q2.x) - t > p.x ||
                Math.max(q.x, q2.x) + t < p.x ||
                Math.min(q.z, q2.z) - t > p.z ||
                Math.max(q.z, q2.z) + t < p.z
            )
                return false;
            return distanceToSegment(p, q, q2) <= t;
        })
    );
}

/**
 * Douglas–Peucker: keeps the end points and every point needed so that no dropped point lies farther than
 * `toleranceM` from the simplified line.
 */
export function simplifyPolyline(points: readonly Point2[], toleranceM: number): Point2[] {
    if (points.length <= 2 || toleranceM <= 0) return points.slice();
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack: [number, number][] = [[0, points.length - 1]];
    while (stack.length > 0) {
        const [first, last] = stack.pop()!;
        let farthest = -1;
        let farthestDistance = toleranceM;
        for (let i = first + 1; i < last; i++) {
            const distance = distanceToSegment(points[i]!, points[first]!, points[last]!);
            if (distance > farthestDistance) {
                farthest = i;
                farthestDistance = distance;
            }
        }
        if (farthest < 0) continue;
        keep[farthest] = 1;
        stack.push([first, farthest], [farthest, last]);
    }
    return points.filter((_, i) => keep[i] === 1);
}
