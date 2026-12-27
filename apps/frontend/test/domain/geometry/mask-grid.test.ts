import { describe, expect, it } from 'vitest';
import { ISO, MaskGrid, keepOffIso } from '@/domain/geometry/mask-grid';

/** 11 × 11 points, 10 m apart. */
const grid = (): MaskGrid => new MaskGrid({ min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 0, z: 100 } }, 10);
const square = (from: number, to: number): { x: number; z: number }[] => [
    { x: from, z: from },
    { x: to, z: from },
    { x: to, z: to },
    { x: from, z: to },
];
const count = (values: Float32Array): number => values.filter((value) => value >= ISO).length;

describe('MaskGrid', () => {
    it('fills the points inside the rings, leaving holes and points off the grid alone', () => {
        const mask = grid();
        const values = mask.layer(0);

        mask.fill(values, [square(15, 75), square(35, 55)], 1);
        mask.fill(values, [square(-75, -15)], 1);

        expect(count(values)).toBe(6 * 6 - 2 * 2);
    });

    it('fills every row when the corners of a ring lie exactly on the rows (regression: rounding left rows out)', () => {
        const mask = new MaskGrid({ min: { x: -499.4389, y: 0, z: -500.9 }, max: { x: 499.4389, y: 0, z: 500.9 } }, 10);
        const rows = Array.from({ length: mask.nz }, (_, j) => mask.z(j));
        const ring = [...rows.map((z) => ({ x: -50, z })), ...rows.toReversed().map((z) => ({ x: 50, z }))];
        const values = mask.layer(0);

        mask.fill(values, [ring], 1);

        const middle = Math.floor(mask.nx / 2);
        // the last row is not inside: rings are half-open
        for (let j = 0; j < mask.nz - 1; j++) expect(values[j * mask.nx + middle], `row ${j}`).toBe(1);
    });

    it('clears a band around a line whose edge lies at the radius', () => {
        const mask = grid();
        const values = mask.layer(1);

        mask.clearAround(
            values,
            [
                { x: 0, z: 50 },
                { x: 100, z: 50 },
            ],
            10,
            false
        );

        const column = Array.from({ length: mask.nz }, (_, j) => values[j * mask.nx + 5]);
        expect(column).toEqual([1, 1, 1, 1, ISO, 0, ISO, 1, 1, 1, 1]);
    });

    it('removes patches below the smallest area and clears the border', () => {
        const mask = grid();
        const values = mask.layer(0);
        mask.fill(values, [square(15, 25)], 1);
        mask.fill(values, [square(45, 105)], 1);

        mask.clearBorder(values);
        mask.removeSmallPatches(values, ISO, 200);

        expect(count(values)).toBe(5 * 5);
    });

    it('moves values off the edge value, each to its side', () => {
        const values = Float32Array.from([0, 0.49, 0.5, 1]);

        keepOffIso(values);

        expect([...values].map((value) => Number(value.toFixed(3)))).toEqual([0, 0.45, 0.55, 1]);
    });
});
