import { describe, expect, it } from 'vitest';
import type { Cliff } from '@/domain/map-data/cliff';
import { bandPolygons, cliffFineSamples, markCliffs } from '@/domain/map-features/cliff-ground';

// 20 × 20 samples of about 20 m
const size = 20;
const span = 400 / 111_195;
const bbox = { minLon: 10, minLat: 47, maxLon: 10 + span / Math.cos((47 * Math.PI) / 180), maxLat: 47 + span };
const lonAt = (share: number): number => bbox.minLon + share * (bbox.maxLon - bbox.minLon);
/** Eastward through the middle: the lower side is south. */
const cliff: Cliff = {
    id: 'way/1',
    line: [
        { lon: lonAt(0.25), lat: 47 + span / 2 },
        { lon: lonAt(0.75), lat: 47 + span / 2 },
    ],
};
const markedRows = (samples: Uint8Array): number[] =>
    [...new Set([...samples].flatMap((value, i) => (value ? [Math.floor(i / size)] : [])))].sort((a, b) => a - b);

describe('markCliffs (FR-FEAT-012)', () => {
    it('marks the ground mostly on the lower side, only along the line', () => {
        const samples = new Uint8Array(size * size);
        markCliffs(samples, [cliff], bbox, size, size, 4);

        // the line lies between the rows 9 and 10
        expect(markedRows(samples)).toEqual([9, 10, 11]);
        expect(samples[10 * size + 10]).toBe(4);
        expect(samples[10 * size + 2]).toBe(0);
    });
});

describe('cliffFineSamples (FR-FEAT-012)', () => {
    const grid = { bbox, width: size, height: size, values: new Float32Array(size * size), minElevation: 0, maxElevation: 0 };

    it('covers the crest and the face', () => {
        const fine = cliffFineSamples(grid, [cliff], 1)!;

        expect(fine.errorM).toBe(1);
        expect(markedRows(fine.mask)).toEqual([9, 10, 11]);
        expect(fine.mask[9 * size + 10]).toBe(1);
        expect(fine.mask[10 * size + 10]).toBe(1);
    });

    it('is undefined without cliffs', () => {
        expect(cliffFineSamples(grid, [], 1)).toBeUndefined();
    });
});

describe('bandPolygons', () => {
    it('spans a rectangle per segment, wider to the right of the line direction', () => {
        const [rectangle] = bandPolygons(
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
            ],
            4,
            1
        );

        expect(rectangle).toEqual([
            { x: 0, z: 4 },
            { x: 10, z: 4 },
            { x: 10, z: -1 },
            { x: 0, z: -1 },
        ]);
    });

    it('adds two wedges at every bend, and at the closing point of a ring', () => {
        const open = [
            { x: 0, z: 0 },
            { x: 10, z: 0 },
            { x: 10, z: 10 },
        ];
        const ring = [...open, { x: 0, z: 10 }, { x: 0, z: 0 }];

        expect(bandPolygons(open, 4, 1)).toHaveLength(2 + 2);
        expect(bandPolygons(ring, 4, 1)).toHaveLength(4 + 2 * 4);
    });
});
