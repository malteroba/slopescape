import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { LonLat } from '@/domain/osm-element';
import { assembleRings, clipLine, clipRing } from '@/domain/osm-geometry';

const BOX = BoundingBox.create(0, 0, 1, 1);

describe('assembleRings', () => {
    it('keeps closed ways as rings', () => {
        const ring: LonLat[] = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 0],
        ];

        expect(assembleRings([ring])).toEqual([ring]);
    });

    it('joins open ways sharing end points, reversing them as needed', () => {
        const rings = assembleRings([
            [
                [0, 0],
                [1, 0],
            ],
            [
                [1, 1],
                [1, 0],
            ],
            [
                [1, 1],
                [0, 1],
                [0, 0],
            ],
        ]);

        expect(rings).toHaveLength(1);
        expect(rings[0]).toHaveLength(5);
        expect(rings[0]![0]).toEqual(rings[0]![4]);
    });

    it('drops chains that do not close', () => {
        expect(
            assembleRings([
                [
                    [0, 0],
                    [1, 0],
                ],
                [
                    [1, 0],
                    [1, 1],
                ],
            ])
        ).toEqual([]);
    });
});

describe('clipRing', () => {
    it('returns a ring inside the box unchanged but open', () => {
        const ring: LonLat[] = [
            [0.2, 0.2],
            [0.8, 0.2],
            [0.8, 0.8],
            [0.2, 0.2],
        ];

        expect(clipRing(ring, BOX)).toEqual(ring.slice(0, -1));
    });

    it('cuts a ring at the box edges', () => {
        const clipped = clipRing(
            [
                [-1, 0.5],
                [0.5, 0.5],
                [0.5, 2],
                [-1, 2],
            ],
            BOX
        );

        expect(clipped).toHaveLength(4);
        for (const [lon, lat] of clipped) {
            expect(lon).toBeGreaterThanOrEqual(0);
            expect(lat).toBeLessThanOrEqual(1);
        }
        expect(clipped).toContainEqual([0, 0.5]);
        expect(clipped).toContainEqual([0.5, 1]);
    });

    it('returns an empty ring outside the box', () => {
        expect(
            clipRing(
                [
                    [2, 2],
                    [3, 2],
                    [3, 3],
                ],
                BOX
            )
        ).toEqual([]);
    });
});

describe('clipLine', () => {
    it('keeps the part inside the box', () => {
        expect(
            clipLine(
                [
                    [-1, 0.5],
                    [0.5, 0.5],
                ],
                BOX
            )
        ).toEqual([
            [
                [0, 0.5],
                [0.5, 0.5],
            ],
        ]);
    });

    it('splits a line that leaves and re-enters the box', () => {
        const pieces = clipLine(
            [
                [0.2, 0.5],
                [0.2, 2],
                [0.8, 2],
                [0.8, 0.5],
            ],
            BOX
        );

        expect(pieces).toEqual([
            [
                [0.2, 0.5],
                [0.2, 1],
            ],
            [
                [0.8, 1],
                [0.8, 0.5],
            ],
        ]);
    });

    it('drops lines outside the box', () => {
        expect(
            clipLine(
                [
                    [2, 2],
                    [3, 3],
                ],
                BOX
            )
        ).toEqual([]);
    });
});
