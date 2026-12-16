import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import type { LonLat, OsmElement } from '@/domain/osm-element';
import { assembleRings, clipLine, clipRing, clipRouteToBox } from '@/domain/osm-geometry';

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

describe('clipRouteToBox', () => {
    const route: OsmElement = {
        type: 'relation',
        id: 1,
        tags: { type: 'route', route: 'bus' },
        members: [
            { type: 'node', ref: 1, role: 'platform', geometry: [[0.5, 0.5]] },
            { type: 'node', ref: 2, role: 'platform', geometry: [[2, 0.5]] },
            { type: 'node', ref: 3, role: 'stop', geometry: [] },
            {
                type: 'way',
                ref: 4,
                role: '',
                geometry: [
                    [0.5, 0.5],
                    [2, 0.5],
                    [2, 0.8],
                    [0.5, 0.8],
                ],
            },
            {
                type: 'way',
                ref: 5,
                role: '',
                geometry: [
                    [3, 3],
                    [4, 4],
                ],
            },
        ],
    };

    it('keeps the members of a route inside the box, a way leaving and re-entering it in pieces', () => {
        expect(clipRouteToBox(route, BOX)).toEqual({
            ...route,
            members: [
                { type: 'node', ref: 1, role: 'platform', geometry: [[0.5, 0.5]], index: 0 },
                { type: 'node', ref: 3, role: 'stop', geometry: [], index: 2 },
                {
                    type: 'way',
                    ref: 4,
                    role: '',
                    index: 3,
                    geometry: [
                        [0.5, 0.5],
                        [1, 0.5],
                    ],
                },
                {
                    type: 'way',
                    ref: 4,
                    role: '',
                    index: 3,
                    geometry: [
                        [1, 0.8],
                        [0.5, 0.8],
                    ],
                },
            ],
        });
    });

    it('drops a route with nothing in the box', () => {
        expect(clipRouteToBox(route, BoundingBox.create(5, 5, 6, 6))).toBeUndefined();
    });

    it('returns other elements as they are', () => {
        const multipolygon: OsmElement = { ...route, tags: { type: 'multipolygon' } };

        expect(clipRouteToBox(multipolygon, BoundingBox.create(5, 5, 6, 6))).toBe(multipolygon);
    });
});
