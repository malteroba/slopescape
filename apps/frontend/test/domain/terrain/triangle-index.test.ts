import { describe, expect, it } from 'vitest';
import { buildTriangleIndex, locateInMesh, trianglesInBox } from '@/domain/terrain/triangle-index';

// 5 × 3 grid split into a large and a small triangle pair: vertices 0, 4, 10, 14 are the corners
const width = 5;
const height = 3;
const indices = Uint32Array.from([14, 0, 10, 0, 14, 4]);

describe('triangle index (ADR-0023)', () => {
    const index = buildTriangleIndex(indices, width, height, 2);

    it('registers each triangle in every bucket its bounds touch', () => {
        expect(index.columns).toBe(2);
        expect(index.rows).toBe(1);
        expect(trianglesInBox(index, 0, 0, 1, 1).sort()).toEqual([0, 1]);
        expect(trianglesInBox(index, 3, 0, 4, 2).sort()).toEqual([0, 1]);
    });

    it('finds a triangle lying in several buckets once and leaves out those beside the box', () => {
        // two triangles per cell of a 9 × 9 grid, and one large triangle over many buckets
        const side = 9;
        const cells = Array.from({ length: (side - 1) ** 2 }, (_, i) => Math.floor(i / (side - 1)) * side + (i % (side - 1)));
        const fine = [0, side * side - 1, side - 1, ...cells.flatMap((v) => [v, v + side, v + 1, v + 1, v + side, v + side + 1])];
        const fineIndex = buildTriangleIndex(Uint32Array.from(fine), side, side, 2);

        const found = trianglesInBox(fineIndex, 2.2, 3.2, 4.8, 3.8);

        // cells 2 to 4 of row 3, two triangles each
        const expected = [2, 3, 4].flatMap((col) => [0, 1].map((half) => 1 + 2 * (3 * (side - 1) + col) + half));
        expect(found.sort((a, b) => a - b)).toEqual([0, ...expected]);
    });

    it('locates a point with its barycentric weights', () => {
        // (1, 2) lies in the south-western triangle (14, 0, 10)
        const { triangle, weights } = locateInMesh(index, indices, width, 1, 2);

        expect(triangle).toBe(0);
        expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
        expect(Math.min(...weights)).toBeGreaterThanOrEqual(0);
        // weight-averaged vertex coordinates give the point back
        const xs = [4, 0, 0];
        const ys = [2, 0, 2];
        expect(weights[0] * xs[0]! + weights[1] * xs[1]! + weights[2] * xs[2]!).toBeCloseTo(1);
        expect(weights[0] * ys[0]! + weights[1] * ys[1]! + weights[2] * ys[2]!).toBeCloseTo(2);
    });

    it('takes the nearest triangle for points just outside', () => {
        expect(locateInMesh(index, indices, width, -0.01, 1).triangle).toBe(0);
    });
});
