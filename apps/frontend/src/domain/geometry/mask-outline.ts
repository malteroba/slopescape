import type { Point2 } from '@/domain/shared/point';
import { pointInRegion, region, ringArea, signedArea } from './polygon-2d';

/** Values at the points of a regular grid in local metres; `i` runs east, `j` south. */
export interface OutlineGrid {
    readonly nx: number;
    readonly nz: number;
    x(i: number): number;
    z(j: number): number;
}

/**
 * The rings around the grid points with a value of at least `iso` (marching squares), interpolated along the grid
 * edges. Outer rings run counter-clockwise seen from above (negative `signedArea`), holes clockwise. The values along
 * the border of the grid must be below `iso`, so that every ring closes. No ring touches itself or another one.
 */
export function traceOutlines(grid: OutlineGrid, values: Float32Array, iso: number): Point2[][] {
    const { nx, nz } = grid;
    /** From the grid edge a ring enters a cell by to the one it leaves by. */
    const next = new Map<number, number>();
    for (let j = 0; j + 1 < nz; j++) {
        for (let i = 0; i + 1 < nx; i++) {
            const nw = j * nx + i;
            // counter-clockwise seen from above
            const corners = [nw, nw + nx, nw + nx + 1, nw + 1];
            const inside = corners.map((k) => values[k]! >= iso);
            const count = inside.filter(Boolean).length;
            if (count === 0 || count === 4) continue;
            const edge = (k: number): number => edgeKey(corners[k]!, corners[(k + 1) % 4]!);
            const leaves: number[] = [];
            const enters: number[] = [];
            for (let k = 0; k < 4; k++) {
                // the inside lies left of the ring, so the ring enters the cell where the walk round it goes outside
                if (inside[k] && !inside[(k + 1) % 4]) leaves.push(k);
                if (!inside[k] && inside[(k + 1) % 4]) enters.push(k);
            }
            const isJoined = corners.reduce((sum, k) => sum + values[k]!, 0) / 4 >= iso;
            for (const k of leaves) {
                // in a saddle, joined corners connect across the cell: the ring cuts off the outside corner after `k`
                const step = (e: number): number => (e - k + 4) % 4;
                const target = enters.length === 1 ? enters[0]! : enters.find((e) => step(e) === (isJoined ? 1 : 3))!;
                next.set(edge(k), edge(target));
            }
        }
    }
    const point = (key: number): Point2 => {
        const low = Math.floor(key / 2);
        const high = low + (key % 2 === 0 ? 1 : nx);
        const t = (iso - values[low]!) / (values[high]! - values[low]!);
        const [i, j] = [low % nx, Math.floor(low / nx)];
        return key % 2 === 0
            ? { x: grid.x(i) + t * (grid.x(i + 1) - grid.x(i)), z: grid.z(j) }
            : { x: grid.x(i), z: grid.z(j) + t * (grid.z(j + 1) - grid.z(j)) };
    };
    const rings: Point2[][] = [];
    for (const start of next.keys()) {
        const ring: Point2[] = [];
        for (let key: number | undefined = start; key !== undefined && next.has(key);) {
            ring.push(point(key));
            const following: number = next.get(key)!;
            next.delete(key);
            key = following;
        }
        rings.push(ring);
    }
    return rings;
}

/** A grid edge by its lower grid point; it runs east (even) or south (odd) from there. */
const edgeKey = (a: number, b: number): number => 2 * Math.min(a, b) + (Math.abs(a - b) === 1 ? 0 : 1);

export interface OutlineSimplification {
    /** Corners cutting off up to this area (m²) are dropped. */
    maxAreaM2: number;
    /** Longest edge made by dropping corners, in metres. */
    maxEdgeM: number;
    /** Whether the outline may run straight from `a` to `b`, e.g. since the ground is even enough there. */
    mayJoin(a: Point2, b: Point2): boolean;
}

/** Dropping a corner that adds area to the inside counts this much more: aisles and clearings stay open. */
const GROWTH_PENALTY = 3;
/** A corner cutting off more than this share of its ring's area is kept, so that small rings keep their size. */
const MAX_RING_SHARE = 0.08;
const MIN_CORNERS = 4;
/** Every pass drops corners up to a multiple of the area of the pass before, so the least important ones go first. */
const PASS_FACTOR = 2;
const PASSES = 8;
const BUCKET_M = 50;

/**
 * Straightens rings by dropping the corners that change the shape the least (after Visvalingam–Whyatt). A corner stays
 * if another corner lies in the triangle it cuts off, so rings without crossings stay without crossings.
 */
export function simplifyOutlines(rings: readonly (readonly Point2[])[], options: OutlineSimplification): Point2[][] {
    const buckets = new CornerBuckets(rings);
    let current = rings.map((ring) => ring.slice());
    const maxAreas = rings.map((ring) => Math.min(options.maxAreaM2, ringArea(ring) * MAX_RING_SHARE));
    for (let pass = PASSES - 1; pass >= 0; pass--) {
        const scale = PASS_FACTOR ** -pass;
        current = current.map((ring, r) => simplifyRing(ring, maxAreas[r]! * scale, options, buckets));
    }
    return current;
}

function simplifyRing(ring: readonly Point2[], maxAreaM2: number, options: OutlineSimplification, buckets: CornerBuckets): Point2[] {
    const kept: Point2[] = [];
    let count = ring.length;
    for (let k = 0; k < ring.length; k++) {
        const b = ring[k]!;
        const a = kept.at(-1) ?? ring.at(-1)!;
        const c = ring[k + 1] ?? kept[0]!;
        const area = signedArea([a, b, c]) / 2;
        const isDropped =
            count > MIN_CORNERS &&
            (area > 0 ? area * GROWTH_PENALTY : -area) <= maxAreaM2 &&
            Math.hypot(c.x - a.x, c.z - a.z) <= options.maxEdgeM &&
            !buckets.hasCornerIn(a, b, c) &&
            options.mayJoin(a, c);
        if (isDropped) {
            buckets.remove(b);
            count--;
        } else kept.push(b);
    }
    return kept;
}

/** The corners of all rings by square buckets. */
class CornerBuckets {
    private readonly buckets = new Map<string, Set<Point2>>();

    constructor(rings: readonly (readonly Point2[])[]) {
        for (const point of rings.flat()) {
            const key = this.key(point.x, point.z);
            const bucket = this.buckets.get(key);
            if (bucket) bucket.add(point);
            else this.buckets.set(key, new Set([point]));
        }
    }

    remove(point: Point2): void {
        this.buckets.get(this.key(point.x, point.z))?.delete(point);
    }

    /** Whether a corner other than its own lies in the triangle (edges included). */
    hasCornerIn(a: Point2, b: Point2, c: Point2): boolean {
        const [minX, maxX] = [Math.min(a.x, b.x, c.x), Math.max(a.x, b.x, c.x)];
        const [minZ, maxZ] = [Math.min(a.z, b.z, c.z), Math.max(a.z, b.z, c.z)];
        for (let x = Math.floor(minX / BUCKET_M); x <= Math.floor(maxX / BUCKET_M); x++) {
            for (let z = Math.floor(minZ / BUCKET_M); z <= Math.floor(maxZ / BUCKET_M); z++) {
                for (const p of this.buckets.get(`${x},${z}`) ?? []) {
                    if (p !== a && p !== b && p !== c && isInTriangle(p, a, b, c)) return true;
                }
            }
        }
        return false;
    }

    private key(x: number, z: number): string {
        return `${Math.floor(x / BUCKET_M)},${Math.floor(z / BUCKET_M)}`;
    }
}

function isInTriangle(p: Point2, a: Point2, b: Point2, c: Point2): boolean {
    const [ab, bc, ca] = [signedArea([a, b, p]), signedArea([b, c, p]), signedArea([c, a, p])];
    return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
}

/** An area with its holes, as traced by `traceOutlines`. */
export interface OutlinedArea {
    outer: Point2[];
    holes: Point2[][];
}

/** The areas inside the (simplified) rings: every hole goes to the smallest outer ring around it, judged by the traced rings. */
export function groupRings(traced: readonly Point2[][], simplified: readonly Point2[][] = traced): OutlinedArea[] {
    const outers = traced.flatMap((ring, k) =>
        signedArea(ring) < 0
            ? [{ ring: region(ring), area: ringArea(ring), outlined: { outer: simplified[k]!, holes: [] as Point2[][] } }]
            : []
    );
    traced.forEach((ring, k) => {
        if (signedArea(ring) < 0) return;
        const around = outers.filter((outer) => pointInRegion(ring[0]!, outer.ring));
        // nested areas: the smallest one around the hole
        const owner = around.reduce<(typeof around)[number] | undefined>((best, o) => (best && best.area <= o.area ? best : o), undefined);
        owner?.outlined.holes.push(simplified[k]!);
    });
    return outers.map((outer) => outer.outlined);
}
