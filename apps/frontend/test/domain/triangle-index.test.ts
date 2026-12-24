import { describe, expect, it } from 'vitest';
import { buildTriangleIndex, interpolateInMesh, trianglesInBox } from '@/domain/triangle-index';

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

    // every vertex at 10 × column + row, which a linear interpolation gives back anywhere
    const values = Float32Array.from({ length: width * height }, (_, i) => 10 * (i % width) + Math.floor(i / width));
    const valueAt = (col: number, row: number): number => interpolateInMesh(index, indices, width, values, 1, 0, col, row);

    it('interpolates between the vertices of the triangle containing the point', () => {
        expect(valueAt(1, 2)).toBeCloseTo(12);
        expect(valueAt(3, 0.5)).toBeCloseTo(30.5);
    });

    it('takes the nearest triangle for points just outside', () => {
        expect(valueAt(-0.01, 1)).toBeCloseTo(0.9);
    });
});
