/**
 * Triangles of a mesh over a `width × height` grid, sorted into square buckets of grid cells, to find the triangles
 * at a point or in a box quickly (ADR-0023). Coordinates are grid coordinates: column, row.
 */
export interface TriangleIndex {
    /** Bucket edge length in grid cells. */
    bucketSize: number;
    columns: number;
    rows: number;
    /** Triangles of bucket `b` are `triangles[offsets[b] … offsets[b + 1]]`. */
    offsets: Uint32Array;
    triangles: Uint32Array;
}

const DEFAULT_BUCKET_SIZE = 4;

/** Signed doubled area of (a, b, p), positive if p lies left of a→b (counter-clockwise seen from above). */
function orient(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
    return (bx - px) * (ay - py) - (by - py) * (ax - px);
}

/** Registers every triangle (three grid vertex indices each) in the buckets its bounding box touches. */
export function buildTriangleIndex(indices: Uint32Array, width: number, height: number, bucketSize = DEFAULT_BUCKET_SIZE): TriangleIndex {
    const columns = Math.max(Math.ceil((width - 1) / bucketSize), 1);
    const rows = Math.max(Math.ceil((height - 1) / bucketSize), 1);
    const triangleCount = indices.length / 3;
    const range = (t: number): [number, number, number, number] => {
        let minC = Infinity;
        let minR = Infinity;
        let maxC = -Infinity;
        let maxR = -Infinity;
        for (let k = 0; k < 3; k++) {
            const v = indices[3 * t + k]!;
            const col = v % width;
            const row = Math.floor(v / width);
            minC = Math.min(minC, col);
            minR = Math.min(minR, row);
            maxC = Math.max(maxC, col);
            maxR = Math.max(maxR, row);
        }
        const bucket = (value: number, count: number): number => Math.min(Math.floor(value / bucketSize), count - 1);
        return [bucket(minC, columns), bucket(minR, rows), bucket(maxC, columns), bucket(maxR, rows)];
    };
    const counts = new Uint32Array(columns * rows + 1);
    for (let t = 0; t < triangleCount; t++) {
        const [c0, r0, c1, r1] = range(t);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) counts[r * columns + c]!++;
    }
    const offsets = new Uint32Array(columns * rows + 1);
    for (let b = 0; b < columns * rows; b++) offsets[b + 1] = offsets[b]! + counts[b]!;
    const fill = offsets.slice(0, columns * rows);
    const triangles = new Uint32Array(offsets[columns * rows]!);
    for (let t = 0; t < triangleCount; t++) {
        const [c0, r0, c1, r1] = range(t);
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) triangles[fill[r * columns + c]!++] = t;
    }
    return { bucketSize, columns, rows, offsets, triangles };
}

/** Each triangle whose bucket overlaps the box (grid coordinates) once; a superset of those overlapping the box. */
export function trianglesInBox(index: TriangleIndex, minCol: number, minRow: number, maxCol: number, maxRow: number): number[] {
    const { bucketSize, columns, rows, offsets, triangles } = index;
    const bucket = (value: number, count: number): number => Math.min(Math.max(Math.floor(value / bucketSize), 0), count - 1);
    const found = new Set<number>();
    for (let r = bucket(minRow, rows); r <= bucket(maxRow, rows); r++) {
        for (let c = bucket(minCol, columns); c <= bucket(maxCol, columns); c++) {
            const b = r * columns + c;
            for (let k = offsets[b]!; k < offsets[b + 1]!; k++) found.add(triangles[k]!);
        }
    }
    return [...found];
}

/**
 * Barycentric weights of the grid point (`col`, `row`) in the triangle containing it, with the triangle's id; on an
 * edge any of the adjacent triangles. Points outside every triangle (rounding at the edge) take the nearest one.
 */
export function locateInMesh(
    index: TriangleIndex,
    indices: Uint32Array,
    width: number,
    col: number,
    row: number
): { triangle: number; weights: [number, number, number] } {
    const { bucketSize, columns, rows, offsets, triangles } = index;
    const c = Math.min(Math.max(Math.floor(col / bucketSize), 0), columns - 1);
    const r = Math.min(Math.max(Math.floor(row / bucketSize), 0), rows - 1);
    const b = r * columns + c;
    let best = { triangle: -1, weights: [1, 0, 0] as [number, number, number], worst: -Infinity };
    for (let k = offsets[b]!; k < offsets[b + 1]!; k++) {
        const t = triangles[k]!;
        const [ax, ay, bx, by, cx, cy] = vertexCoordinates(indices, width, t);
        const area = orient(ax, ay, bx, by, cx, cy);
        const w0 = orient(bx, by, cx, cy, col, row) / area;
        const w1 = orient(cx, cy, ax, ay, col, row) / area;
        const w2 = orient(ax, ay, bx, by, col, row) / area;
        const worst = Math.min(w0, w1, w2);
        if (worst >= 0) return { triangle: t, weights: [w0, w1, w2] };
        if (worst > best.worst) best = { triangle: t, weights: [w0, w1, w2], worst };
    }
    return { triangle: best.triangle, weights: best.weights };
}

/**
 * Linear interpolation of `vertexValues` (one per grid vertex, every `stride`-th entry from `offset`) at the grid point
 * (`col`, `row`) in the mesh triangle containing it, as `locateInMesh` but without allocations: the hot path of
 * `terrainHeightAt`. NaN if the bucket is empty.
 */
export function interpolateInMesh(
    index: TriangleIndex,
    indices: Uint32Array,
    width: number,
    vertexValues: Float32Array,
    stride: number,
    offset: number,
    col: number,
    row: number
): number {
    const { bucketSize, columns, rows, offsets, triangles } = index;
    const c = Math.min(Math.max(Math.floor(col / bucketSize), 0), columns - 1);
    const r = Math.min(Math.max(Math.floor(row / bucketSize), 0), rows - 1);
    const b = r * columns + c;
    let bestWorst = -Infinity;
    let best = NaN;
    for (let k = offsets[b]!; k < offsets[b + 1]!; k++) {
        const t = triangles[k]!;
        const ia = indices[3 * t]!;
        const ib = indices[3 * t + 1]!;
        const ic = indices[3 * t + 2]!;
        const ax = ia % width;
        const ay = (ia - ax) / width;
        const bx = ib % width;
        const by = (ib - bx) / width;
        const cx = ic % width;
        const cy = (ic - cx) / width;
        const area = orient(ax, ay, bx, by, cx, cy);
        const w0 = orient(bx, by, cx, cy, col, row) / area;
        const w1 = orient(cx, cy, ax, ay, col, row) / area;
        const w2 = 1 - w0 - w1;
        const worst = Math.min(w0, w1, w2);
        if (worst >= bestWorst) {
            bestWorst = worst;
            best =
                w0 * vertexValues[ia * stride + offset]! +
                w1 * vertexValues[ib * stride + offset]! +
                w2 * vertexValues[ic * stride + offset]!;
            if (worst >= 0) return best;
        }
    }
    return best;
}

/** Grid coordinates (col, row) of the three vertices of triangle `t`. */
export function vertexCoordinates(indices: Uint32Array, width: number, t: number): [number, number, number, number, number, number] {
    const a = indices[3 * t]!;
    const b = indices[3 * t + 1]!;
    const c = indices[3 * t + 2]!;
    return [a % width, Math.floor(a / width), b % width, Math.floor(b / width), c % width, Math.floor(c / width)];
}
