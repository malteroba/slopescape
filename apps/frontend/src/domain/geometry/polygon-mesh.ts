import earcut from 'earcut';
import type { Point2 } from '@/domain/shared/point';

/** Doubled area in m² below which a triangle counts as degenerate; points this close to an edge are not inserted. */
const MIN_DOUBLE_AREA = 1e-3;

/** Doubled signed area of (a, b, c), positive for counter-clockwise seen from above (x east, z south). */
const orient = (a: Point2, b: Point2, c: Point2): number => (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);

/**
 * Constrained Delaunay triangulation of a polygon with holes, with points inserted into it. The rings stay mesh edges:
 * earcut triangulates the polygon, edges inside it are flipped until they meet the Delaunay criterion, and every
 * inserted point splits its triangle (as in `buildTerrainMesh`). `candidates` are points that may be inserted; each
 * triangle knows the ones inside it, so no point has to be searched for.
 *
 * Half-edge form: triangle `t` has the edges `3t … 3t + 2`, `triangles[e]` is the start point of edge `e`,
 * `halfedges[e]` the opposite edge of the neighbouring triangle, -1 on a ring.
 */
export class PolygonMesh {
    /** The points of the rings (outer ring first), then the inserted ones. */
    readonly points: Point2[];
    readonly triangles: number[] = [];
    readonly halfedges: number[] = [];
    /** Candidates inside each triangle. */
    private readonly inside: number[][] = [];
    /** Triangle of every candidate in the polygon that is not inserted yet. */
    private readonly triangleOf = new Map<number, number>();

    /** `candidatesIn` gives the candidates in a box (a superset is fine). */
    constructor(
        rings: readonly (readonly Point2[])[],
        private readonly candidates: readonly Point2[],
        candidatesIn: (minX: number, minZ: number, maxX: number, maxZ: number) => Iterable<number>
    ) {
        this.points = rings.flat();
        const holes: number[] = [];
        let start = 0;
        for (const ring of rings.slice(0, -1)) holes.push((start += ring.length));
        const found = earcut(
            this.points.flatMap((p) => [p.x, p.z]),
            holes
        );
        for (let k = 0; k < found.length; k += 3) {
            const [a, b, c] = [found[k]!, found[k + 1]!, found[k + 2]!];
            const area = orient(this.points[a]!, this.points[b]!, this.points[c]!);
            this.triangles.push(...(area < 0 ? [a, c, b] : [a, b, c]));
        }
        this.link();
        for (let t = 0; t < this.triangles.length / 3; t++) {
            const [a, b, c] = this.corners(t);
            const own: number[] = [];
            const box = [Math.min(a.x, b.x, c.x), Math.min(a.z, b.z, c.z), Math.max(a.x, b.x, c.x), Math.max(a.z, b.z, c.z)] as const;
            for (const id of candidatesIn(...box)) {
                if (this.triangleOf.has(id) || this.clearance(t, candidates[id]!) < 0) continue;
                own.push(id);
                this.triangleOf.set(id, t);
            }
            this.inside.push(own);
        }
        for (let e = 0; e < this.halfedges.length; e++) this.legalize(e);
    }

    /** Whether the candidate lies in the polygon and is not a point of the mesh yet. */
    isOpen(candidate: number): boolean {
        return this.triangleOf.has(candidate);
    }

    /** Barycentric weights of an open candidate in its triangle, with the triangle's points. */
    locate(candidate: number): { corners: [number, number, number]; weights: [number, number, number] } {
        const t = this.triangleOf.get(candidate)!;
        const p = this.candidates[candidate]!;
        const [a, b, c] = this.corners(t);
        const area = orient(a, b, c);
        return {
            corners: [this.triangles[3 * t]!, this.triangles[3 * t + 1]!, this.triangles[3 * t + 2]!],
            weights: [orient(b, c, p) / area, orient(c, a, p) / area, orient(a, b, p) / area],
        };
    }

    /** Makes an open candidate a point of the mesh and returns its index; undefined if it lies on an edge. */
    insert(candidate: number): number | undefined {
        const t = this.triangleOf.get(candidate)!;
        const p = this.candidates[candidate]!;
        this.triangleOf.delete(candidate);
        const own = this.inside[t]!.filter((id) => id !== candidate);
        this.inside[t] = own;
        if (this.clearance(t, p) < MIN_DOUBLE_AREA) return undefined;
        const pn = this.points.push(p) - 1;
        const e = 3 * t;
        const [a, b, c] = [this.triangles[e]!, this.triangles[e + 1]!, this.triangles[e + 2]!];
        const [ab, bc, ca] = [this.halfedges[e]!, this.halfedges[e + 1]!, this.halfedges[e + 2]!];
        const n = this.triangles.length;
        this.setTriangle(e, a, b, pn, ab, n + 2, n + 4);
        this.setTriangle(n, b, c, pn, bc, n + 5, e + 1);
        this.setTriangle(n + 3, c, a, pn, ca, e + 2, n + 1);
        this.distribute(own, [t, n / 3, n / 3 + 1]);
        this.legalize(e);
        this.legalize(n);
        this.legalize(n + 3);
        return pn;
    }

    private corners(t: number): [Point2, Point2, Point2] {
        return [this.points[this.triangles[3 * t]!]!, this.points[this.triangles[3 * t + 1]!]!, this.points[this.triangles[3 * t + 2]!]!];
    }

    /** Smallest doubled area of `p` with an edge of triangle `t`; negative outside. */
    private clearance(t: number, p: Point2): number {
        const [a, b, c] = this.corners(t);
        return Math.min(orient(a, b, p), orient(b, c, p), orient(c, a, p));
    }

    /** Finds the opposite of every edge. */
    private link(): void {
        const byEnds = new Map<number, number>();
        const count = this.points.length;
        const end = (e: number): number => this.triangles[e - (e % 3) + ((e + 1) % 3)]!;
        for (let e = 0; e < this.triangles.length; e++) byEnds.set(this.triangles[e]! * count + end(e), e);
        for (let e = 0; e < this.triangles.length; e++) this.halfedges.push(byEnds.get(end(e) * count + this.triangles[e]!) ?? -1);
    }

    private setTriangle(e: number, a: number, b: number, c: number, ab: number, bc: number, ca: number): void {
        [a, b, c].forEach((point, k) => (this.triangles[e + k] = point));
        [ab, bc, ca].forEach((opposite, k) => {
            this.halfedges[e + k] = opposite;
            if (opposite >= 0) this.halfedges[opposite] = e + k;
        });
    }

    /** Hands the candidates to the triangle of `among` they lie in. */
    private distribute(ids: readonly number[], among: readonly number[]): void {
        for (const t of among) this.inside[t] = [];
        if (ids.length === 0) return;
        for (const id of ids) {
            let best = among[0]!;
            let bestClearance = -Infinity;
            for (const t of among) {
                const clearance = this.clearance(t, this.candidates[id]!);
                if (clearance > bestClearance) [best, bestClearance] = [t, clearance];
            }
            this.inside[best]!.push(id);
            this.triangleOf.set(id, best);
        }
    }

    /** Flips edge `first` if it violates the Delaunay criterion, then checks the edges behind it. */
    private legalize(first: number): void {
        const stack = [first];
        while (stack.length > 0) {
            const e = stack.pop()!;
            const o = this.halfedges[e]!;
            if (o < 0) continue;
            const e0 = e - (e % 3);
            const o0 = o - (o % 3);
            const [eNext, ePrevious] = [e0 + ((e + 1) % 3), e0 + ((e + 2) % 3)];
            const [oNext, oPrevious] = [o0 + ((o + 1) % 3), o0 + ((o + 2) % 3)];
            const [a, b, c, d] = [this.triangles[e]!, this.triangles[o]!, this.triangles[ePrevious]!, this.triangles[oPrevious]!];
            const [pa, pb, pc, pd] = [this.points[a]!, this.points[b]!, this.points[c]!, this.points[d]!];
            if (!inCircle(pa, pb, pc, pd)) continue;
            // rounding must not turn a triangle over
            if (orient(pc, pa, pd) <= 0 || orient(pd, pb, pc) <= 0) continue;
            const [bc, ca] = [this.halfedges[eNext]!, this.halfedges[ePrevious]!];
            const [ad, db] = [this.halfedges[oNext]!, this.halfedges[oPrevious]!];
            const [t, u] = [e0 / 3, o0 / 3];
            this.setTriangle(e0, c, a, d, ca, ad, o0 + 2);
            this.setTriangle(o0, d, b, c, db, bc, e0 + 2);
            // before the first distribution every triangle has its own list already
            if (this.inside[t] && this.inside[u]) this.distribute([...this.inside[t], ...this.inside[u]], [t, u]);
            stack.push(e0, e0 + 1, o0, o0 + 1);
        }
    }
}

/** Whether `p` lies clearly inside the circumcircle of the counter-clockwise triangle (a, b, c). */
function inCircle(a: Point2, b: Point2, c: Point2, p: Point2): boolean {
    const [dx, dz, ex, ez, fx, fz] = [a.x - p.x, a.z - p.z, b.x - p.x, b.z - p.z, c.x - p.x, c.z - p.z];
    const [ap, bp, cp] = [dx * dx + dz * dz, ex * ex + ez * ez, fx * fx + fz * fz];
    // z runs south, which turns the usual sign around
    const determinant = dx * (ez * cp - bp * fz) - dz * (ex * cp - bp * fx) + ap * (ex * fz - ez * fx);
    return determinant < -1e-9 * Math.max(ap, bp, cp) ** 2;
}
