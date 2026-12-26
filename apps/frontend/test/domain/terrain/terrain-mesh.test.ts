import { describe, expect, it } from 'vitest';
import { type TerrainMesh, buildTerrainMesh, buildTerrainMeshFrom, mergedFineSamples } from '@/domain/terrain/terrain-mesh';

/** Deterministic hilly test terrain: two bumps, a ridge and some noise (metres). */
function hills(width: number, height: number): Float32Array {
    const values = new Float32Array(width * height);
    for (let row = 0; row < height; row++) {
        for (let col = 0; col < width; col++) {
            const bump = (cx: number, cy: number, r: number, h: number): number =>
                h * Math.exp(-((col - cx) ** 2 + (row - cy) ** 2) / (r * r));
            const ridge = 40 * Math.max(0, 1 - Math.abs(col - row) / 6);
            const noise = (((col * 7919 + row * 104729) % 97) / 97) * 3;
            values[row * width + col] = 1000 + bump(10, 12, 8, 120) + bump(30, 20, 5, 80) + ridge + noise;
        }
    }
    return values;
}

const point = (mesh: TerrainMesh, width: number, v: number): [number, number] => [
    mesh.samples[v]! % width,
    Math.floor(mesh.samples[v]! / width),
];

function triangles(mesh: TerrainMesh, width: number): [number, number][][] {
    return Array.from({ length: mesh.indices.length / 3 }, (_, t) => [0, 1, 2].map((k) => point(mesh, width, mesh.indices[3 * t + k]!)));
}

/** Doubled signed area, positive for counter-clockwise seen from above (rows run south). */
const orient = ([ax, ay]: number[], [bx, by]: number[], [cx, cy]: number[]): number =>
    (bx! - cx!) * (ay! - cy!) - (by! - cy!) * (ax! - cx!);

/** Largest deviation of any sample from the mesh surface. */
function maxDeviation(mesh: TerrainMesh, values: Float32Array, width: number, height: number): number {
    const z = (x: number, y: number): number => values[y * width + x]!;
    let worst = 0;
    const covered = new Uint8Array(width * height);
    for (const [a, b, c] of triangles(mesh, width)) {
        const area = orient(a!, b!, c!);
        for (let y = Math.min(a![1], b![1], c![1]); y <= Math.max(a![1], b![1], c![1]); y++) {
            for (let x = Math.min(a![0], b![0], c![0]); x <= Math.max(a![0], b![0], c![0]); x++) {
                const w0 = orient(b!, c!, [x, y]);
                const w1 = orient(c!, a!, [x, y]);
                const w2 = orient(a!, b!, [x, y]);
                if (w0 < 0 || w1 < 0 || w2 < 0) continue;
                covered[y * width + x] = 1;
                const surface = (w0 * z(...a!) + w1 * z(...b!) + w2 * z(...c!)) / area;
                worst = Math.max(worst, Math.abs(surface - z(x, y)));
            }
        }
    }
    expect(covered.every((c) => c === 1)).toBe(true);
    return worst;
}

describe('buildTerrainMesh (ADR-0023)', () => {
    const width = 41;
    const height = 33;
    const values = hills(width, height);

    it.each([0.5, 2, 10])('keeps every sample within %f m of the surface', (maxError) => {
        const mesh = buildTerrainMesh(values, width, height, maxError);

        expect(maxDeviation(mesh, values, width, height)).toBeLessThanOrEqual(maxError + 1e-3);
    });

    it('uses fewer triangles for a larger error', () => {
        const fine = buildTerrainMesh(values, width, height, 0.5).indices.length;
        const coarse = buildTerrainMesh(values, width, height, 10).indices.length;

        expect(coarse).toBeLessThan(fine / 3);
        expect(fine).toBeLessThan((width - 1) * (height - 1) * 2 * 3);
    });

    it('needs two triangles for a plane', () => {
        const plane = Float32Array.from({ length: width * height }, (_, i) => 1000 + (i % width) * 2 + Math.floor(i / width));

        const mesh = buildTerrainMesh(plane, width, height, 0.1);

        expect(mesh.indices).toHaveLength(6);
        expect(Array.from(mesh.samples).sort((a, b) => a - b)).toEqual([0, width - 1, (height - 1) * width, height * width - 1]);
    });

    it('winds every triangle counter-clockwise seen from above, without degenerate triangles', () => {
        const mesh = buildTerrainMesh(values, width, height, 1);

        for (const [a, b, c] of triangles(mesh, width)) expect(orient(a!, b!, c!)).toBeGreaterThan(0);
    });

    it('uses every sample at most once and keeps the grid edges as the boundary', () => {
        const mesh = buildTerrainMesh(values, width, height, 1);
        const edges = new Map<string, number>();
        for (const [a, b, c] of triangles(mesh, width)) {
            for (const [p, q] of [
                [a!, b!],
                [b!, c!],
                [c!, a!],
            ]) {
                const key = [p, q].map(String).sort().join('|');
                edges.set(key, (edges.get(key) ?? 0) + 1);
            }
        }

        expect(new Set(mesh.samples).size).toBe(mesh.samples.length);
        for (const [key, count] of edges) {
            if (count === 2) continue;
            const [[px, py], [qx, qy]] = key.split('|').map((s) => s.split(',').map(Number)) as [number[], number[]];
            const onBorder = (px === qx && (px === 0 || px === width - 1)) || (py === qy && (py === 0 || py === height - 1));
            expect(onBorder, `boundary edge ${key}`).toBe(true);
        }
    });

    it('is a Delaunay triangulation in metres', () => {
        const cellX = 9;
        const cellZ = 6;
        const mesh = buildTerrainMesh(values, width, height, 3, { cellX, cellZ });
        const metres = triangles(mesh, width).map((t) => t.map(([x, y]) => [x * cellX, y * cellZ] as const));
        const vertices = Array.from(mesh.samples, (s) => [(s % width) * cellX, Math.floor(s / width) * cellZ] as const);
        let violations = 0;

        for (const [a, b, c] of metres) {
            // circumcircle
            const d = 2 * (a![0] * (b![1] - c![1]) + b![0] * (c![1] - a![1]) + c![0] * (a![1] - b![1]));
            const sq = (p: readonly number[]): number => p[0]! ** 2 + p[1]! ** 2;
            const ux = (sq(a!) * (b![1] - c![1]) + sq(b!) * (c![1] - a![1]) + sq(c!) * (a![1] - b![1])) / d;
            const uy = (sq(a!) * (c![0] - b![0]) + sq(b!) * (a![0] - c![0]) + sq(c!) * (b![0] - a![0])) / d;
            const r = Math.hypot(a![0] - ux, a![1] - uy);
            for (const v of vertices) if (Math.hypot(v[0] - ux, v[1] - uy) < r - 1e-6 * r) violations++;
        }
        expect(violations).toBe(0);
    });

    it('reproduces the grid exactly with an error of 0', () => {
        const small = hills(9, 7);

        expect(maxDeviation(buildTerrainMesh(small, 9, 7, 0), small, 9, 7)).toBeLessThan(1e-3);
    });
});

describe('buildTerrainMeshFrom: steep and gentle ground (ADR-0052)', () => {
    const size = 41;
    /** The same bumps on a gentle slope in the west and a steep one in the east. */
    const slopes = Float32Array.from({ length: size * size }, (_, i) => {
        const col = i % size;
        return 1000 + 2 * col + 18 * Math.max(col - 20, 0) + (((col * 7919 + Math.floor(i / size) * 104729) % 97) / 97) * 6;
    });
    const input = { elevations: slopes, width: size, height: size, maxErrorM: 8, cellX: 10, cellZ: 10 };
    const verticesIn = (mesh: TerrainMesh, from: number, to: number): number =>
        [...mesh.samples].filter((sample) => sample % size >= from && sample % size < to).length;

    it('gives steep ground smaller facets', () => {
        const even = buildTerrainMeshFrom(input);
        const mesh = buildTerrainMeshFrom({ ...input, steepErrorM: 2 });

        expect(verticesIn(mesh, 28, 40)).toBeGreaterThan(3 * verticesIn(even, 28, 40));
        expect(verticesIn(mesh, 1, 13)).toBeLessThan(verticesIn(mesh, 28, 40) / 3);
    });

    it('never makes them larger than elsewhere', () => {
        expect(buildTerrainMeshFrom({ ...input, steepErrorM: 20 })).toEqual(buildTerrainMeshFrom(input));
    });

    it('adds a calm normal per triangle', () => {
        const { indices, calmNormals } = buildTerrainMeshFrom(input);

        expect(calmNormals).toHaveLength(indices.length);
    });
});

describe('mergedFineSamples', () => {
    it('joins the samples and keeps the smaller error', () => {
        const a = { mask: Uint8Array.of(1, 0, 0), errorM: 2 };
        const b = { mask: Uint8Array.of(0, 0, 1), errorM: 1 };

        expect(mergedFineSamples(a, b)).toEqual({ mask: Uint8Array.of(1, 0, 1), errorM: 1 });
        expect(mergedFineSamples(a, undefined)).toBe(a);
        expect(mergedFineSamples(undefined, undefined)).toBeUndefined();
    });
});
