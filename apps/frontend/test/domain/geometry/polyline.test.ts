import { describe, expect, it } from 'vitest';
import { clipToBounds, densify } from '@/domain/geometry/polyline';

const bounds = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 0, z: 10 } };

describe('densify', () => {
    it('inserts points so that no segment is longer than the spacing', () => {
        const xs = densify(
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
            ],
            4
        ).map((p) => p.x);
        expect(xs).toHaveLength(4);
        [0, 10 / 3, 20 / 3, 10].forEach((x, i) => expect(xs[i]).toBeCloseTo(x));
    });
});

describe('clipToBounds', () => {
    it('keeps lines inside the bounds unchanged', () => {
        const line = [
            { x: 1, z: 1 },
            { x: 5, z: 5 },
            { x: 9, z: 1 },
        ];
        expect(clipToBounds(line, bounds)).toEqual([line]);
    });

    it('cuts segments at the border', () => {
        expect(
            clipToBounds(
                [
                    { x: -10, z: 5 },
                    { x: 5, z: 5 },
                ],
                bounds
            )
        ).toEqual([
            [
                { x: 0, z: 5 },
                { x: 5, z: 5 },
            ],
        ]);
    });

    it('splits a line that leaves and re-enters the bounds', () => {
        const pieces = clipToBounds(
            [
                { x: 2, z: 5 },
                { x: 5, z: 20 },
                { x: 8, z: 5 },
            ],
            bounds
        );
        expect(pieces).toHaveLength(2);
        expect(pieces[0]![1]!.z).toBeCloseTo(10);
        expect(pieces[1]![0]!.z).toBeCloseTo(10);
    });

    it('drops lines completely outside', () => {
        expect(
            clipToBounds(
                [
                    { x: 20, z: 20 },
                    { x: 30, z: 20 },
                ],
                bounds
            )
        ).toEqual([]);
    });
});
