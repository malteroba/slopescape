import { type SlopeFaces, calmNormals, slopeFaces, steepness } from './slope-faces';

/**
 * A simplified triangulation of an elevation grid (ADR-0023): every vertex is a grid sample, every sample lies
 * within the requested error of the triangle above or below it.
 */
export interface TerrainMesh {
    /** Grid index (`row * width + col`) of each vertex. */
    samples: Uint32Array;
    /** Three vertex indices per triangle, counter-clockwise seen from above (as the full grid's indices). */
    indices: Uint32Array;
    /** Shading of gentle ground per triangle, see `calmNormals`; unset = every facet is shaded with its own normal. */
    calmNormals?: Int8Array;
}

export interface TerrainMeshOptions {
    /** Grid spacing in metres east-west and north-south; the Delaunay criterion is evaluated in metres. */
    cellX?: number;
    cellZ?: number;
    /** Samples whose error may only be `errorM` (less than the general one), e.g. those of the water channels. */
    fine?: FineSamples;
    /** Steep faces may only be `errorM` off (less than the general error): small facets in rock, large ones in snow. */
    steep?: { faces: SlopeFaces; errorM: number };
}

export interface FineSamples {
    /** 1 for each such sample of the grid. */
    mask: Uint8Array;
    errorM: number;
}

/** The samples of both, with the smaller of their errors. */
export function mergedFineSamples(a: FineSamples | undefined, b: FineSamples | undefined): FineSamples | undefined {
    if (!a || !b) return a ?? b;
    return { mask: a.mask.map((value, i) => value | b.mask[i]!), errorM: Math.min(a.errorM, b.errorM) };
}

/**
 * Triangulates the `width × height` grid `elevations` (row-major from the north-west, metres) so that no sample
 * deviates more than `maxErrorM` from the surface: greedy insertion of the sample with the largest vertical error
 * into a Delaunay triangulation (Garland & Heckbert; the structure follows "Delatin"). Starts from the four corners,
 * so the grid edges stay the mesh boundary.
 */
export function buildTerrainMesh(
    elevations: Float32Array,
    width: number,
    height: number,
    maxErrorM: number,
    options: TerrainMeshOptions = {}
): TerrainMesh {
    const triangulation = new Triangulation(
        elevations,
        width,
        height,
        options.cellX ?? 1,
        options.cellZ ?? 1,
        errorWeights(elevations.length, maxErrorM, options)
    );
    while (triangulation.maxError() > maxErrorM) triangulation.refine();
    return triangulation.mesh();
}

/** How much the error of each sample counts: one that may be off less counts as if it were off more, so all are compared with `maxErrorM`. */
function errorWeights(count: number, maxErrorM: number, { fine, steep }: TerrainMeshOptions): Float32Array | undefined {
    if (!fine && !steep) return undefined;
    const weights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        let errorM = maxErrorM;
        if (steep && steep.errorM < maxErrorM) errorM += (steep.errorM - maxErrorM) * steepness(steep.faces, i);
        if (fine?.mask[i]) errorM = Math.min(errorM, fine.errorM);
        weights[i] = maxErrorM / errorM;
    }
    return weights;
}

/**
 * Signed doubled area of (a, b, c) in grid coordinates (x = column, y = row); positive for the counter-clockwise
 * order seen from above, since rows run southwards.
 */
function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
    return (bx - cx) * (ay - cy) - (by - cy) * (ax - cx);
}

/** Whether p lies inside the circumcircle of the positively oriented triangle (a, b, c). */
function inCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, px: number, py: number): boolean {
    const dx = ax - px;
    const dy = ay - py;
    const ex = bx - px;
    const ey = by - py;
    const fx = cx - px;
    const fy = cy - py;
    const ap = dx * dx + dy * dy;
    const bp = ex * ex + ey * ey;
    const cp = fx * fx + fy * fy;
    return dx * (ey * cp - bp * fy) - dy * (ex * cp - bp * fx) + ap * (ex * fy - ey * fx) < 0;
}

/**
 * Incremental triangulation in half-edge form: triangle `t` has the edges `3t … 3t + 2`, `triangles[e]` is the
 * start point of edge `e`, `halfedges[e]` the opposite edge of the neighbouring triangle (-1 on the boundary).
 * Triangles whose candidate is unknown wait in `pending`; the others are in a max-heap by their error.
 */
class Triangulation {
    private readonly coords: number[] = [];
    private readonly triangles: number[] = [];
    private readonly halfedges: number[] = [];
    private readonly candidates: number[] = [];
    private readonly queue: number[] = [];
    private readonly queueIndices: number[] = [];
    private readonly errors: number[] = [];
    private readonly pending: number[] = [];

    constructor(
        private readonly elevations: Float32Array,
        private readonly width: number,
        height: number,
        private readonly cellX: number,
        private readonly cellZ: number,
        private readonly weights: Float32Array | undefined
    ) {
        const x1 = width - 1;
        const y1 = height - 1;
        const p0 = this.addPoint(0, 0);
        const p1 = this.addPoint(x1, 0);
        const p2 = this.addPoint(0, y1);
        const p3 = this.addPoint(x1, y1);
        const t0 = this.addTriangle(p3, p0, p2, -1, -1, -1);
        this.addTriangle(p0, p3, p1, t0, -1, -1);
        this.flush();
    }

    /** Largest vertical error (weighted for the fine samples) of any sample against the current mesh. */
    maxError(): number {
        return this.errors[0] ?? 0;
    }

    /** Inserts the sample with the largest error. */
    refine(): void {
        this.step();
        this.flush();
    }

    mesh(): TerrainMesh {
        const samples = new Uint32Array(this.coords.length / 2);
        for (let i = 0; i < samples.length; i++) samples[i] = this.coords[2 * i + 1]! * this.width + this.coords[2 * i]!;
        return { samples, indices: Uint32Array.from(this.triangles) };
    }

    private heightAt(x: number, y: number): number {
        return this.elevations[y * this.width + x]!;
    }

    private flush(): void {
        for (const t of this.pending) {
            this.findCandidate(t);
        }
        this.pending.length = 0;
    }

    /** Scans the samples inside triangle `t` (edges included) for the largest error and queues it. */
    private findCandidate(t: number): void {
        const { coords, triangles } = this;
        const p0 = triangles[3 * t]!;
        const p1 = triangles[3 * t + 1]!;
        const p2 = triangles[3 * t + 2]!;
        const p0x = coords[2 * p0]!;
        const p0y = coords[2 * p0 + 1]!;
        const p1x = coords[2 * p1]!;
        const p1y = coords[2 * p1 + 1]!;
        const p2x = coords[2 * p2]!;
        const p2y = coords[2 * p2 + 1]!;
        const minX = Math.min(p0x, p1x, p2x);
        const minY = Math.min(p0y, p1y, p2y);
        const maxX = Math.max(p0x, p1x, p2x);
        const maxY = Math.max(p0y, p1y, p2y);
        // barycentric weights (unnormalised) at the bounding box corner, stepped incrementally
        let w00 = orient(p1x, p1y, p2x, p2y, minX, minY);
        let w01 = orient(p2x, p2y, p0x, p0y, minX, minY);
        let w02 = orient(p0x, p0y, p1x, p1y, minX, minY);
        const a01 = p1y - p0y;
        const b01 = p0x - p1x;
        const a12 = p2y - p1y;
        const b12 = p1x - p2x;
        const a20 = p0y - p2y;
        const b20 = p2x - p0x;
        const area = orient(p0x, p0y, p1x, p1y, p2x, p2y);
        const z0 = this.heightAt(p0x, p0y) / area;
        const z1 = this.heightAt(p1x, p1y) / area;
        const z2 = this.heightAt(p2x, p2y) / area;
        let maxError = 0;
        let mx = 0;
        let my = 0;
        for (let y = minY; y <= maxY; y++) {
            // skip ahead to where the row enters the triangle
            let dx = 0;
            if (w00 < 0 && a12 !== 0) dx = Math.max(dx, Math.floor(-w00 / a12));
            if (w01 < 0 && a20 !== 0) dx = Math.max(dx, Math.floor(-w01 / a20));
            if (w02 < 0 && a01 !== 0) dx = Math.max(dx, Math.floor(-w02 / a01));
            let w0 = w00 + a12 * dx;
            let w1 = w01 + a20 * dx;
            let w2 = w02 + a01 * dx;
            let wasInside = false;
            for (let x = minX + dx; x <= maxX; x++) {
                if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
                    wasInside = true;
                    let error = Math.abs(z0 * w0 + z1 * w1 + z2 * w2 - this.heightAt(x, y));
                    if (this.weights) error *= this.weights[y * this.width + x]!;
                    if (error > maxError) {
                        maxError = error;
                        mx = x;
                        my = y;
                    }
                } else if (wasInside) {
                    break;
                }
                w0 += a12;
                w1 += a20;
                w2 += a01;
            }
            w00 += b12;
            w01 += b20;
            w02 += b01;
        }
        const isVertex = (mx === p0x && my === p0y) || (mx === p1x && my === p1y) || (mx === p2x && my === p2y);
        if (isVertex) maxError = 0;
        this.candidates[2 * t] = mx;
        this.candidates[2 * t + 1] = my;
        this.queuePush(t, maxError);
    }

    /** Inserts the candidate of the worst triangle: three new triangles, or four if it lies on an edge. */
    private step(): void {
        const t = this.queuePop();
        const { coords, triangles, halfedges } = this;
        const e0 = t * 3;
        const e1 = e0 + 1;
        const e2 = e0 + 2;
        const p0 = triangles[e0]!;
        const p1 = triangles[e1]!;
        const p2 = triangles[e2]!;
        const ax = coords[2 * p0]!;
        const ay = coords[2 * p0 + 1]!;
        const bx = coords[2 * p1]!;
        const by = coords[2 * p1 + 1]!;
        const cx = coords[2 * p2]!;
        const cy = coords[2 * p2 + 1]!;
        const px = this.candidates[2 * t]!;
        const py = this.candidates[2 * t + 1]!;
        const pn = this.addPoint(px, py);

        if (orient(ax, ay, bx, by, px, py) === 0) {
            this.splitEdge(pn, e0);
        } else if (orient(bx, by, cx, cy, px, py) === 0) {
            this.splitEdge(pn, e1);
        } else if (orient(cx, cy, ax, ay, px, py) === 0) {
            this.splitEdge(pn, e2);
        } else {
            const h0 = halfedges[e0]!;
            const h1 = halfedges[e1]!;
            const h2 = halfedges[e2]!;
            const t0 = this.addTriangle(p0, p1, pn, h0, -1, -1, e0);
            const t1 = this.addTriangle(p1, p2, pn, h1, -1, t0 + 1);
            const t2 = this.addTriangle(p2, p0, pn, h2, t0 + 2, t1 + 1);
            this.legalize(t0);
            this.legalize(t1);
            this.legalize(t2);
        }
    }

    private addPoint(x: number, y: number): number {
        const i = this.coords.length >> 1;
        this.coords.push(x, y);
        return i;
    }

    /** Writes a triangle at edge index `e` (default: appended), links its neighbours and marks it pending. */
    private addTriangle(a: number, b: number, c: number, ab: number, bc: number, ca: number, e = this.triangles.length): number {
        const t = e / 3;
        const { triangles, halfedges } = this;
        triangles[e] = a;
        triangles[e + 1] = b;
        triangles[e + 2] = c;
        halfedges[e] = ab;
        halfedges[e + 1] = bc;
        halfedges[e + 2] = ca;
        if (ab >= 0) halfedges[ab] = e;
        if (bc >= 0) halfedges[bc] = e + 1;
        if (ca >= 0) halfedges[ca] = e + 2;
        this.candidates[2 * t] = 0;
        this.candidates[2 * t + 1] = 0;
        this.queueIndices[t] = -1;
        this.pending.push(t);
        return e;
    }

    /** Flips edge `a` if it violates the Delaunay criterion (in metres), then checks the edges behind it. */
    private legalize(a: number): void {
        const { triangles, halfedges, coords } = this;
        const b = halfedges[a]!;
        if (b < 0) return;
        const a0 = a - (a % 3);
        const b0 = b - (b % 3);
        const al = a0 + ((a + 1) % 3);
        const ar = a0 + ((a + 2) % 3);
        const bl = b0 + ((b + 2) % 3);
        const br = b0 + ((b + 1) % 3);
        const p0 = triangles[ar]!;
        const pr = triangles[a]!;
        const pl = triangles[al]!;
        const p1 = triangles[bl]!;
        const x = (p: number): number => coords[2 * p]! * this.cellX;
        const y = (p: number): number => coords[2 * p + 1]! * this.cellZ;
        if (!inCircle(x(p0), y(p0), x(pr), y(pr), x(pl), y(pl), x(p1), y(p1))) return;
        const hal = halfedges[al]!;
        const har = halfedges[ar]!;
        const hbl = halfedges[bl]!;
        const hbr = halfedges[br]!;
        this.queueRemove(a0 / 3);
        this.queueRemove(b0 / 3);
        const t0 = this.addTriangle(p0, p1, pl, -1, hbl, hal, a0);
        const t1 = this.addTriangle(p1, p0, pr, t0, har, hbr, b0);
        this.legalize(t0 + 1);
        this.legalize(t1 + 2);
    }

    /** Inserts `pn` on edge `a`: splits its triangle, and the neighbouring one unless `a` is on the boundary. */
    private splitEdge(pn: number, a: number): void {
        const { triangles, halfedges } = this;
        const a0 = a - (a % 3);
        const al = a0 + ((a + 1) % 3);
        const ar = a0 + ((a + 2) % 3);
        const p0 = triangles[ar]!;
        const pr = triangles[a]!;
        const pl = triangles[al]!;
        const hal = halfedges[al]!;
        const har = halfedges[ar]!;
        const b = halfedges[a]!;
        if (b < 0) {
            const t0 = this.addTriangle(pn, p0, pr, -1, har, -1, a0);
            const t1 = this.addTriangle(p0, pn, pl, t0, -1, hal);
            this.legalize(t0 + 1);
            this.legalize(t1 + 2);
            return;
        }
        const b0 = b - (b % 3);
        const bl = b0 + ((b + 2) % 3);
        const br = b0 + ((b + 1) % 3);
        const p1 = triangles[bl]!;
        const hbl = halfedges[bl]!;
        const hbr = halfedges[br]!;
        this.queueRemove(b0 / 3);
        const t0 = this.addTriangle(p0, pr, pn, har, -1, -1, a0);
        const t1 = this.addTriangle(pr, p1, pn, hbr, -1, t0 + 1, b0);
        const t2 = this.addTriangle(p1, pl, pn, hbl, -1, t1 + 1);
        const t3 = this.addTriangle(pl, p0, pn, hal, t0 + 2, t2 + 1);
        this.legalize(t0);
        this.legalize(t1);
        this.legalize(t2);
        this.legalize(t3);
    }

    // max-heap of triangles by error; queueIndices[t] = heap position of t, -1 if not queued

    private queuePush(t: number, error: number): void {
        const i = this.queue.length;
        this.queueIndices[t] = i;
        this.queue.push(t);
        this.errors.push(error);
        this.queueUp(i);
    }

    private queuePop(): number {
        const n = this.queue.length - 1;
        this.queueSwap(0, n);
        this.queueDown(0, n);
        return this.queuePopBack();
    }

    private queuePopBack(): number {
        const t = this.queue.pop()!;
        this.errors.pop();
        this.queueIndices[t] = -1;
        return t;
    }

    private queueRemove(t: number): void {
        const i = this.queueIndices[t]!;
        if (i < 0) {
            // not queued yet: drop it from the pending list
            const p = this.pending.indexOf(t);
            if (p >= 0) {
                this.pending[p] = this.pending[this.pending.length - 1]!;
                this.pending.pop();
            }
            return;
        }
        const n = this.queue.length - 1;
        if (n !== i) {
            this.queueSwap(i, n);
            if (!this.queueDown(i, n)) this.queueUp(i);
        }
        this.queuePopBack();
    }

    private queueLess(i: number, j: number): boolean {
        return this.errors[i]! > this.errors[j]!;
    }

    private queueSwap(i: number, j: number): void {
        const pi = this.queue[i]!;
        const pj = this.queue[j]!;
        this.queue[i] = pj;
        this.queue[j] = pi;
        this.queueIndices[pi] = j;
        this.queueIndices[pj] = i;
        const e = this.errors[i]!;
        this.errors[i] = this.errors[j]!;
        this.errors[j] = e;
    }

    private queueUp(j0: number): void {
        let j = j0;
        while (j > 0) {
            const i = (j - 1) >> 1;
            if (i === j || !this.queueLess(j, i)) break;
            this.queueSwap(i, j);
            j = i;
        }
    }

    private queueDown(i0: number, n: number): boolean {
        let i = i0;
        for (;;) {
            const j1 = 2 * i + 1;
            if (j1 >= n || j1 < 0) break;
            const j2 = j1 + 1;
            let j = j1;
            if (j2 < n && this.queueLess(j2, j1)) j = j2;
            if (!this.queueLess(j, i)) break;
            this.queueSwap(i, j);
            i = j;
        }
        return i > i0;
    }
}

/** Everything `buildTerrainMesh` needs, as plain data that can be posted to a worker. */
export interface TerrainMeshInput {
    /** True elevations (before vertical exaggeration), row-major from the north-west. */
    elevations: Float32Array;
    width: number;
    height: number;
    maxErrorM: number;
    /** Largest error on steep faces, see `TerrainMeshOptions.steep`; unset = `maxErrorM` everywhere. */
    steepErrorM?: number;
    cellX: number;
    cellZ: number;
    fine?: FineSamples;
}

/** The mesh with the calm normals of its gentle ground. */
export function buildTerrainMeshFrom({ steepErrorM, ...input }: TerrainMeshInput): TerrainMesh {
    const { elevations, width, height, maxErrorM, ...options } = input;
    const faces = slopeFaces(input);
    const mesh = buildTerrainMesh(elevations, width, height, maxErrorM, {
        ...options,
        ...(steepErrorM !== undefined && { steep: { faces, errorM: steepErrorM } }),
    });
    return { ...mesh, calmNormals: calmNormals(faces, mesh.samples, mesh.indices) };
}
