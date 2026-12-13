import type { Point2 } from './feature-layers';

/** Angle between the points of a round outer corner. */
const ARC_STEP_RAD = Math.PI / 12;

/** A band split into simple polygons to fill (they may overlap) and the polylines of its border. */
export interface BandShape {
    fills: Point2[][];
    outlines: Point2[][];
}

/**
 * The band of `width` around the polyline `points` (local metres): one simple polygon (`bandRing`) where possible;
 * otherwise (the line crosses itself, turns back within the width, …) the line is halved at a vertex until every piece
 * gives one, and a disc closes each joint. The border is the border of the union: of every polygon the parts not
 * inside another one.
 */
export function bandShape(points: readonly Point2[], width: number): BandShape {
    const line = withoutDuplicates(points);
    if (line.length < 2 || width <= 0) return { fills: [], outlines: [] };
    const half = width / 2;
    const fills: Point2[][] = [];
    const addPiece = (from: number, to: number): void => {
        const piece = line.slice(from, to + 1);
        const ring = to - from > 1 ? bandRing(piece, width) : segmentRing(piece[0]!, piece[1]!, half);
        if (ring) {
            fills.push(ring);
            return;
        }
        const middle = Math.floor((from + to) / 2);
        addPiece(from, middle);
        addPiece(middle, to);
        fills.push(disc(line[middle]!, half));
    };
    addPiece(0, line.length - 1);
    if (fills.length === 1) return { fills, outlines: [[...fills[0]!, fills[0]![0]!]] };
    const regions = fills.map((ring) => region(ring));
    const outlines = fills.flatMap((ring, i) =>
        outsideRegions(
            [...ring, ring[0]!],
            regions.filter((_, k) => k !== i)
        )
    );
    return { fills, outlines };
}

/**
 * The outline of a band of `width` around the polyline `points`, as a simple ring: both sides offset by half the width,
 * round on the outer side of bends, flat across both ends; where the inner side of a bend tighter than half the width
 * loops back on itself, the loop is cut off. `undefined` for a line closing or crossing itself and where no simple ring
 * remains, e.g. a line turning back within the width.
 */
function bandRing(line: readonly Point2[], width: number): Point2[] | undefined {
    // a line closing or crossing itself encloses ground that a single ring would fill
    if (encloses(line)) return undefined;
    const half = width / 2;
    const left = offsetSide(line, half);
    const right = offsetSide([...line].reverse(), half);
    const ring = removeInnerLoops([...left, ...right], line, half);
    if (!ring || !isSimple(ring)) return undefined;
    // a ring around a loop of the line would fill the hole inside it: a band is never larger than its length times its
    // width plus a full circle for the round corners
    let length = 0;
    for (let i = 1; i < line.length; i++) length += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z);
    return area(ring) <= length * width + Math.PI * half * half ? ring : undefined;
}

/** The band of one segment, a rectangle. */
function segmentRing(a: Point2, b: Point2, half: number): Point2[] {
    const [nx, nz] = leftNormal(a, b);
    return [
        { x: a.x + nx * half, z: a.z + nz * half },
        { x: b.x + nx * half, z: b.z + nz * half },
        { x: b.x - nx * half, z: b.z - nz * half },
        { x: a.x - nx * half, z: a.z - nz * half },
    ];
}

function disc(centre: Point2, radius: number): Point2[] {
    const points: Point2[] = [];
    for (let k = 0; k < 2 * Math.PI - 1e-9; k += ARC_STEP_RAD)
        points.push({ x: centre.x + Math.cos(k) * radius, z: centre.z + Math.sin(k) * radius });
    return points;
}

function inRing(p: Point2, ring: readonly Point2[]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
}

/** A polygon with holes and its bounding box. */
export interface Region {
    outer: Point2[];
    holes: Point2[][];
    min: Point2;
    max: Point2;
}

export function region(outer: Point2[], holes: Point2[][] = []): Region {
    const xs = outer.map((p) => p.x);
    const zs = outer.map((p) => p.z);
    return { outer, holes, min: { x: Math.min(...xs), z: Math.min(...zs) }, max: { x: Math.max(...xs), z: Math.max(...zs) } };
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
    if (inRing(p, r.outer) && !r.holes.some((hole) => inRing(p, hole))) return true;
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

function distanceToSegment(p: Point2, a: Point2, b: Point2): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length2 = dx * dx + dz * dz;
    const t = length2 > 0 ? Math.min(Math.max(((p.x - a.x) * dx + (p.z - a.z) * dz) / length2, 0), 1) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
}

/** Around `b` on the left side of a→b→c, from the offset of a→b to the offset of b→c, both ends included. */
function outerArc(a: Point2, b: Point2, c: Point2, half: number): Point2[] {
    const [nx, nz] = leftNormal(a, b);
    const [mx, mz] = leftNormal(b, c);
    const from = Math.atan2(nz, nx);
    // the short way from the one normal to the other: the turn angle
    let sweep = Math.atan2(mz, mx) - from;
    if (sweep > Math.PI) sweep -= 2 * Math.PI;
    if (sweep < -Math.PI) sweep += 2 * Math.PI;
    const steps = Math.max(Math.ceil(Math.abs(sweep) / ARC_STEP_RAD), 1);
    const arc: Point2[] = [];
    for (let k = 0; k <= steps; k++) {
        const angle = from + (sweep * k) / steps;
        arc.push({ x: b.x + Math.cos(angle) * half, z: b.z + Math.sin(angle) * half });
    }
    return arc;
}

function area(ring: readonly Point2[]): number {
    let sum = 0;
    for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        sum += p.x * q.z - q.x * p.z;
    }
    return Math.abs(sum) / 2;
}

function encloses(line: readonly Point2[]): boolean {
    const first = line[0]!;
    const last = line[line.length - 1]!;
    if (line.length > 2 && Math.hypot(first.x - last.x, first.z - last.z) < 1e-6) return true;
    for (let i = 0; i + 1 < line.length; i++) {
        for (let j = i + 2; j + 1 < line.length; j++) {
            if (crossing(line[i]!, line[i + 1]!, line[j]!, line[j + 1]!)) return true;
        }
    }
    return false;
}

function withoutDuplicates(points: readonly Point2[]): Point2[] {
    return points.filter((p, i) => i === 0 || Math.hypot(p.x - points[i - 1]!.x, p.z - points[i - 1]!.z) > 1e-6);
}

/** Unit normal to the left of a→b (x east, z south: left is (dz, -dx)). */
function leftNormal(a: Point2, b: Point2): [number, number] {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = Math.hypot(dx, dz);
    return [dz / length, -dx / length];
}

/**
 * The left side of the band along `line`: every segment offset by `half`; at a bend turning away from this side an
 * arc around the vertex, at a bend towards it both offset ends (the crossing between them is cut later).
 */
function offsetSide(line: readonly Point2[], half: number): Point2[] {
    const side: Point2[] = [];
    for (let i = 0; i + 1 < line.length; i++) {
        const a = line[i]!;
        const b = line[i + 1]!;
        const [nx, nz] = leftNormal(a, b);
        side.push({ x: a.x + nx * half, z: a.z + nz * half }, { x: b.x + nx * half, z: b.z + nz * half });
        const c = line[i + 2];
        if (!c) continue;
        // turning right (clockwise seen from above) opens a gap on the left side: fill it with an arc around b
        const turn = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
        if (turn > 0) side.push(...outerArc(a, b, c, half).slice(1, -1));
    }
    return side;
}

/** Where p1→p2 crosses q1→q2, as a fraction along p1→p2 (ends included). */
function crossingParameter(p1: Point2, p2: Point2, q1: Point2, q2: Point2): number | undefined {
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
function crossing(p1: Point2, p2: Point2, q1: Point2, q2: Point2): Point2 | undefined {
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

/** Distance from `p` to the polyline `line`. */
function distanceToLine(p: Point2, line: readonly Point2[]): number {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, distanceToSegment(p, line[i]!, line[i + 1]!));
    return best;
}

/**
 * Cuts off the loops where the ring crosses itself: of the two parts between the crossing segments, the one with
 * points closer than `half` to the line (inside the band, e.g. on the inner side of a tight bend) goes. `undefined`
 * if that does not decide it, i.e. the band overlaps itself.
 */
function removeInnerLoops(input: Point2[], line: readonly Point2[], half: number): Point2[] | undefined {
    let ring = input;
    const inside = (points: readonly Point2[]): boolean => points.some((p) => distanceToLine(p, line) < half * (1 - 1e-6));
    for (let i = 0; i < ring.length; i++) {
        for (let j = i + 2; j < ring.length; j++) {
            if (i === 0 && j === ring.length - 1) continue;
            const hit = crossing(ring[i]!, ring[i + 1]!, ring[j]!, ring[(j + 1) % ring.length]!);
            if (!hit) continue;
            const loop = [hit, ...ring.slice(i + 1, j + 1)];
            const rest = [...ring.slice(0, i + 1), hit, ...ring.slice(j + 1)];
            const loopInside = inside(loop.slice(1));
            // the loop is usually the small part: test the large rest only when that does not decide it
            if (loopInside && loop.length <= rest.length) {
                ring = rest;
                // the ring before segment i is unchanged and free of crossings: go on with segment i
                i--;
                break;
            }
            const restInside = inside([...ring.slice(0, i + 1), ...ring.slice(j + 1)]);
            if (!loopInside && !restInside) return undefined;
            // both inside: other loops of the inner side are still part of the ring, cut off the smaller part first
            ring = loopInside && !restInside ? rest : loop;
            i = -1;
            break;
        }
    }
    return ring;
}

/** Whether p1→p2 and q1→q2 lie on one line and share more than a point. */
function overlapping(p1: Point2, p2: Point2, q1: Point2, q2: Point2): boolean {
    const dx = p2.x - p1.x;
    const dz = p2.z - p1.z;
    const length2 = dx * dx + dz * dz;
    const off = (q: Point2): number => Math.abs((q.x - p1.x) * dz - (q.z - p1.z) * dx) / Math.sqrt(length2);
    if (off(q1) > 1e-6 || off(q2) > 1e-6) return false;
    const along = (q: Point2): number => ((q.x - p1.x) * dx + (q.z - p1.z) * dz) / length2;
    const [from, to] = [along(q1), along(q2)].sort((a, b) => a - b);
    return Math.min(1, to!) - Math.max(0, from!) > 1e-9;
}

function isSimple(ring: readonly Point2[]): boolean {
    for (let i = 0; i < ring.length; i++) {
        for (let j = i + 2; j < ring.length; j++) {
            if (i === 0 && j === ring.length - 1) continue;
            const [p, q, r, t] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[(j + 1) % ring.length]!];
            if (crossing(p, q, r, t) || overlapping(p, q, r, t)) return false;
        }
    }
    return true;
}
