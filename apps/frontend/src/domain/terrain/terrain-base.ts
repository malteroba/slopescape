import type { Vec3 } from '@/domain/shared/geo';

/** Closed underside of the terrain: four vertical walls along the grid edges plus a flat bottom. */
export interface TerrainBase {
    /** Local y of the bottom face. */
    baseY: number;
    positions: Float32Array;
    /** Counter-clockwise seen from outside, so face normals point outwards. */
    indices: Uint32Array;
}

const MIN_DEPTH_M = 100;
const DEPTH_PER_RELIEF = 0.15;

/** Bottom sits below the lowest terrain point by 15 % of the relief, at least 100 m. */
export function baseYFor(minY: number, maxY: number): number {
    return minY - Math.max(MIN_DEPTH_M, (maxY - minY) * DEPTH_PER_RELIEF);
}

/**
 * Builds walls and bottom for a row-major `width × height` grid of positions (row 0 = north, -z).
 * Wall top vertices are copies of the grid edge vertices that the surface uses (`isUsed`, default all; a simplified
 * mesh keeps only some), so the solid is watertight.
 */
export function buildTerrainBase(
    width: number,
    height: number,
    positions: Float32Array,
    baseY: number,
    isUsed: (index: number) => boolean = () => true
): TerrainBase {
    const vertexAt = (row: number, col: number): Vec3 => {
        const i = (row * width + col) * 3;
        return { x: positions[i]!, y: positions[i + 1]!, z: positions[i + 2]! };
    };
    /** The used vertices of one grid edge, given as (row, col) pairs in order. */
    const edge = (cells: [number, number][]): Vec3[] =>
        cells.filter(([row, col]) => isUsed(row * width + col)).map(([row, col]) => vertexAt(row, col));
    const edges: { vertices: Vec3[]; outward: { x: number; z: number } }[] = [
        { vertices: edge(range(width).map((col) => [0, col])), outward: { x: 0, z: -1 } },
        { vertices: edge(range(width).map((col) => [height - 1, col])), outward: { x: 0, z: 1 } },
        { vertices: edge(range(height).map((row) => [row, 0])), outward: { x: -1, z: 0 } },
        { vertices: edge(range(height).map((row) => [row, width - 1])), outward: { x: 1, z: 0 } },
    ];

    const wallVertexCount = edges.reduce((sum, edge) => sum + edge.vertices.length * 2, 0);
    const wallIndexCount = edges.reduce((sum, edge) => sum + Math.max(edge.vertices.length - 1, 0) * 6, 0);
    const out = new Float32Array((wallVertexCount + 4) * 3);
    const indices = new Uint32Array(wallIndexCount + 6);
    let v = 0;
    let k = 0;

    for (const { vertices, outward } of edges) {
        const first = v;
        for (const p of vertices) {
            out.set([p.x, p.y, p.z, p.x, baseY, p.z], v * 3);
            v += 2;
        }
        if (vertices.length < 2) continue;
        // Triangle (top0, bottom0, top1) has a normal along (-dz, 0, dx); flip when that points inwards.
        const dx = vertices[1]!.x - vertices[0]!.x;
        const dz = vertices[1]!.z - vertices[0]!.z;
        const flip = -dz * outward.x + dx * outward.z < 0;
        for (let s = 0; s < vertices.length - 1; s++) {
            const t0 = first + s * 2;
            const b0 = t0 + 1;
            const t1 = t0 + 2;
            const b1 = t0 + 3;
            indices.set(flip ? [t0, t1, b0, t1, b1, b0] : [t0, b0, t1, t1, b0, b1], k);
            k += 6;
        }
    }

    const nw = vertexAt(0, 0);
    const ne = vertexAt(0, width - 1);
    const sw = vertexAt(height - 1, 0);
    const se = vertexAt(height - 1, width - 1);
    out.set([nw.x, baseY, nw.z, ne.x, baseY, ne.z, sw.x, baseY, sw.z, se.x, baseY, se.z], v * 3);
    // facing down (-y)
    indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k);

    return { baseY, positions: out, indices };
}

function range(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i);
}
