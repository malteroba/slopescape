import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { ElevationGrid } from '@/domain/elevation-grid';
import { fillNoData, mosaic, resampleGrid, sampleBilinear } from '@/domain/grid-operations';

/** 2×2 grid over [0,2]×[0,2]: sample centres at lon 0.5/1.5, lat 1.5 (row 0) / 0.5 (row 1). */
const square = (values: number[], bbox = BoundingBox.create(0, 0, 2, 2)): ElevationGrid =>
    new ElevationGrid({ bbox, width: 2, height: 2 }, Float32Array.from(values), 'zero');

describe('sampleBilinear', () => {
    const grid = square([0, 100, 200, 300]);

    it('returns sample values at sample centres', () => {
        expect(sampleBilinear(grid, { lon: 1.5, lat: 0.5 })).toBe(300);
    });

    it('interpolates between samples', () => {
        expect(sampleBilinear(grid, { lon: 1, lat: 1 })).toBe(150);
    });

    it('clamps between the outer sample centre and the edge', () => {
        expect(sampleBilinear(grid, { lon: 0, lat: 2 })).toBe(0);
    });

    it('returns undefined outside the bbox', () => {
        expect(sampleBilinear(grid, { lon: 2.1, lat: 1 })).toBeUndefined();
    });
});

describe('mosaic', () => {
    it('takes each sample from the window containing it', () => {
        const west = square([10, 10, 10, 10], BoundingBox.create(0, 0, 1, 1));
        const east = square([20, 20, 20, 20], BoundingBox.create(1, 0, 2, 1));

        const grid = mosaic([west, east], { bbox: BoundingBox.create(0, 0, 2, 1), width: 4, height: 1 });

        expect(Array.from(grid.values)).toEqual([10, 10, 20, 20]);
    });

    it('fills samples not covered by any window with zero', () => {
        const west = square([10, 10, 10, 10], BoundingBox.create(0, 0, 1, 1));

        const grid = mosaic([west], { bbox: BoundingBox.create(0, 0, 2, 1), width: 2, height: 1 }, 'zero');

        expect(Array.from(grid.values)).toEqual([10, 0]);
        expect(grid.noDataFill).toBe('zero');
    });
});

describe('resampleGrid', () => {
    it('reproduces the source when the target has the same spec', () => {
        const source = square([1, 2, 3, 4]);

        expect(Array.from(resampleGrid(source, source.spec).values)).toEqual([1, 2, 3, 4]);
    });

    it('downsamples by interpolation', () => {
        const grid = resampleGrid(square([0, 100, 200, 300]), { bbox: BoundingBox.create(0, 0, 2, 2), width: 1, height: 1 });

        expect(Array.from(grid.values)).toEqual([150]);
    });
});

describe('fillNoData', () => {
    it('replaces no-data values with zero', () => {
        expect(Array.from(fillNoData(Float32Array.from([5, -9999, 7]), 3, 1, -9999, 'zero'))).toEqual([5, 0, 7]);
    });

    it('replaces no-data values with the nearest valid value', () => {
        const values = Float32Array.from([5, Number.NaN, Number.NaN, Number.NaN, Number.NaN, 9]);

        expect(Array.from(fillNoData(values, 3, 2, Number.NaN, 'nearest'))).toEqual([5, 5, 9, 5, 9, 9]);
    });

    it('falls back to zero when no value is valid', () => {
        expect(Array.from(fillNoData(Float32Array.from([Number.NaN, Number.NaN]), 2, 1, Number.NaN, 'nearest'))).toEqual([0, 0]);
    });

    it('does not modify the input', () => {
        const values = Float32Array.from([Number.NaN, 1]);
        fillNoData(values, 2, 1, Number.NaN, 'zero');

        expect(Number.isNaN(values[0])).toBe(true);
    });
});
