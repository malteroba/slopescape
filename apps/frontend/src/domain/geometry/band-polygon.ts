import type { Point2 } from '@/domain/shared/point';
import { distanceToSegment, outsideRegions, region, ringArea, segmentCrossing } from './polygon-2d';

/** Angle between the points of a round outer corner. */
const ARC_STEP_RAD = Math.PI / 12;

/** Lines meeting at an end within this distance share that end (one OSM node). */
const SAME_END_M = 0.01;

/** Bends of less than this angle open no visible gap. */
const MIN_JOINT_RAD = 1e-3;

/** How far a wedge reaches into the bands beside it: surfaces only touching each other let single pixels through. */
const JOINT_OVERLAP_M = 0.25;

/** Bands turning back further than this run side by side (e.g. carriageways merging at a portal): they keep flat ends. */
const MAX_JOINT_RAD = (150 * Math.PI) / 180;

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
 * Wedges closing the gaps between bands that end at the same point: OSM splits a road wherever one of its tags changes,
 * and as every band ends flat, a bend at such a point stays open on its outer side. Bands around a point leave ground
 * uncovered only where two neighbouring ones are more than 180° apart; the wedge there runs round from the edge of the
 * one to the edge of the other, also between different widths. A point where only one band ends keeps its flat end.
 */
export function bandJoints(bands: readonly { points: readonly Point2[]; width: number }[]): Point2[][] {
    const ends = new Map<string, { centre: Point2; arms: { angle: number; half: number }[] }>();
    for (const { points, width } of bands) {
        const line = withoutDuplicates(points);
        if (line.length < 2 || width <= 0) continue;
        for (const [end, next] of [
            [line[0]!, line[1]!],
            [line.at(-1)!, line.at(-2)!],
        ] as const) {
            const key = `${Math.round(end.x / SAME_END_M)},${Math.round(end.z / SAME_END_M)}`;
            const joint = ends.get(key) ?? { centre: end, arms: [] };
            joint.arms.push({ angle: Math.atan2(next.z - end.z, next.x - end.x), half: width / 2 });
            ends.set(key, joint);
        }
    }
    const wedges: Point2[][] = [];
    for (const { centre, arms } of ends.values()) {
        if (arms.length < 2) continue;
        arms.sort((a, b) => a.angle - b.angle);
        for (const [i, arm] of arms.entries()) {
            const next = arms[i + 1] ?? { ...arms[0]!, angle: arms[0]!.angle + 2 * Math.PI };
            const sweep = next.angle - arm.angle - Math.PI;
            if (sweep < MIN_JOINT_RAD || sweep > MAX_JOINT_RAD) continue;
            const steps = Math.ceil(sweep / ARC_STEP_RAD);
            const from = arm.angle + Math.PI / 2;
            const at = (angle: number, radius: number, origin = centre): Point2 => ({
                x: origin.x + Math.cos(angle) * radius,
                z: origin.z + Math.sin(angle) * radius,
            });
            const wedge = [at(from + sweep / 2 + Math.PI, JOINT_OVERLAP_M), at(from, arm.half, at(arm.angle, JOINT_OVERLAP_M))];
            for (let k = 0; k <= steps; k++) {
                wedge.push(at(from + (sweep * k) / steps, arm.half + ((next.half - arm.half) * k) / steps));
            }
            wedge.push(at(from + sweep, next.half, at(next.angle, JOINT_OVERLAP_M)));
            wedges.push(wedge);
        }
    }
    return wedges;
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
    // nor much smaller than its length times its width (a degenerate outline)
    const area = ringArea(ring);
    return area <= length * width + Math.PI * half * half && area >= length * width * 0.3 ? ring : undefined;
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

function encloses(line: readonly Point2[]): boolean {
    const first = line[0]!;
    const last = line[line.length - 1]!;
    if (line.length > 2 && Math.hypot(first.x - last.x, first.z - last.z) < 1e-6) return true;
    for (let i = 0; i + 1 < line.length; i++) {
        for (let j = i + 2; j + 1 < line.length; j++) {
            if (segmentCrossing(line[i]!, line[i + 1]!, line[j]!, line[j + 1]!)) return true;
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

/** Distance from `p` to the polyline `line`. */
function distanceToLine(p: Point2, line: readonly Point2[]): number {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) best = Math.min(best, distanceToSegment(p, line[i]!, line[i + 1]!));
    return best;
}

/**
 * Cuts off the loops where the ring crosses itself. Of the two parts between the crossing segments the smaller one (by
 * area) goes if it is a sliver or has points closer than `half` to the line (inside the band, e.g. the inner side of
 * a tight bend). `undefined` otherwise: the band overlaps itself and has no simple outline.
 */
function removeInnerLoops(input: Point2[], line: readonly Point2[], half: number): Point2[] | undefined {
    let ring = input;
    const inside = (points: readonly Point2[]): boolean => points.some((p) => distanceToLine(p, line) < half * (1 - 1e-6));
    const sliver = half * half * 0.05;
    for (let i = 0; i < ring.length; i++) {
        for (let j = i + 2; j < ring.length; j++) {
            if (i === 0 && j === ring.length - 1) continue;
            const hit = segmentCrossing(ring[i]!, ring[i + 1]!, ring[j]!, ring[(j + 1) % ring.length]!);
            if (!hit) continue;
            const loop = [hit, ...ring.slice(i + 1, j + 1)];
            const rest = [...ring.slice(0, i + 1), hit, ...ring.slice(j + 1)];
            const loopIsSmaller = ringArea(loop) <= ringArea(rest);
            const smaller = loopIsSmaller ? loop : rest;
            if (ringArea(smaller) >= sliver && !inside(smaller.filter((p) => p !== hit))) return undefined;
            ring = loopIsSmaller ? rest : loop;
            // after cutting the loop the ring before segment i is unchanged and free of crossings: go on with segment i
            i = loopIsSmaller ? i - 1 : -1;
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
            if (segmentCrossing(p, q, r, t) || overlapping(p, q, r, t)) return false;
        }
    }
    return true;
}
