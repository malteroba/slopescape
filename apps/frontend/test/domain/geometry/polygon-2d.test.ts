import { describe, expect, it } from 'vitest';
import {
    crossingParameter,
    distanceToSegment,
    outsideRegions,
    pointInRegion,
    pointInRing,
    region,
    ringArea,
    segmentCrossing,
    signedArea,
    simplifyPolyline,
} from '@/domain/geometry/polygon-2d';
import type { Point2 } from '@/domain/shared/point';

const square = (x0: number, z0: number, size: number): Point2[] => [
    { x: x0, z: z0 },
    { x: x0 + size, z: z0 },
    { x: x0 + size, z: z0 + size },
    { x: x0, z: z0 + size },
];

describe('polygon-2d', () => {
    it('measures rings, negative when counter-clockwise seen from above', () => {
        const ring = square(0, 0, 10);

        expect(ringArea(ring)).toBe(100);
        expect(signedArea(ring)).toBe(200);
        expect(signedArea([...ring].reverse())).toBe(-200);
    });

    it('tests points against rings and regions with holes', () => {
        const donut = region(square(0, 0, 10), [square(4, 4, 2)]);

        expect(pointInRing({ x: 5, z: 5 }, donut.outer)).toBe(true);
        expect(pointInRegion({ x: 2, z: 2 }, donut)).toBe(true);
        expect(pointInRegion({ x: 5, z: 5 }, donut)).toBe(false);
        expect(pointInRegion({ x: 12, z: 5 }, donut)).toBe(false);
        expect(donut.min).toEqual({ x: 0, z: 0 });
        expect(donut.max).toEqual({ x: 10, z: 10 });
    });

    it('measures distances and crossings of segments', () => {
        const a = { x: 0, z: 0 };
        const b = { x: 10, z: 0 };

        expect(distanceToSegment({ x: 5, z: 3 }, a, b)).toBe(3);
        expect(distanceToSegment({ x: 13, z: 4 }, a, b)).toBe(5);
        expect(crossingParameter(a, b, { x: 4, z: -1 }, { x: 4, z: 1 })).toBeCloseTo(0.4);
        expect(segmentCrossing(a, b, { x: 4, z: -1 }, { x: 4, z: 1 })).toEqual({ x: 4, z: 0 });
        expect(segmentCrossing(a, b, { x: 4, z: 1 }, { x: 4, z: 2 })).toBeUndefined();
    });

    it('keeps the parts of a polyline outside the regions, or on their border within the tolerance', () => {
        const line = [
            { x: -10, z: 5 },
            { x: 20, z: 5 },
        ];

        expect(outsideRegions(line, [region(square(0, 0, 10))])).toEqual([
            [
                { x: -10, z: 5 },
                { x: 0, z: 5 },
            ],
            [
                { x: 10, z: 5 },
                { x: 20, z: 5 },
            ],
        ]);
        expect(outsideRegions(line, [region(square(0, 5, 10))], 0.5)).toEqual([
            [
                { x: -10, z: 5 },
                { x: 0, z: 5 },
            ],
            [
                { x: 10, z: 5 },
                { x: 20, z: 5 },
            ],
        ]);
        expect(outsideRegions(line, [])).toEqual([line]);
    });

    it('cuts lines at regions with many edges and holes exactly where they are inside', () => {
        // a wavy ring with many edges, a hole in it and one reaching over its border
        const ring = (cx: number, cz: number, radius: number, count: number): Point2[] =>
            Array.from({ length: count }, (_, i) => {
                const angle = (2 * Math.PI * i) / count;
                const r = radius * (1 + 0.2 * Math.sin(7 * angle));
                return { x: cx + r * Math.cos(angle), z: cz + r * Math.sin(angle) };
            });
        const wavy = region(ring(0, 0, 100, 300), [ring(10, 5, 30, 40), ring(95, 0, 20, 12)]);

        for (let z = -130; z <= 130; z += 7.3) {
            const line = [
                { x: -150, z },
                { x: 150, z: z + 11 },
            ];
            const parts = outsideRegions(line, [wavy]);
            for (let x = -149.5; x < 150; x += 1.7) {
                const p = { x, z: z + (11 * (x + 150)) / 300 };
                const outside = parts.some((part) => part[0]!.x <= x && part.at(-1)!.x >= x);
                expect(outside, `${p.x}, ${p.z}`).toBe(!pointInRegion(p, wavy));
            }
        }
    });
});

describe('simplifyPolyline', () => {
    it('drops points within the tolerance and keeps the ends and the corners beyond it', () => {
        const line = [
            { x: 0, z: 0 },
            { x: 5, z: 0.4 },
            { x: 10, z: 0 },
            { x: 15, z: 5 },
            { x: 20, z: 2.7 },
            { x: 25, z: 0 },
        ];

        expect(simplifyPolyline(line, 1)).toEqual([line[0], line[2], line[3], line[5]]);
        expect(simplifyPolyline(line, 0)).toEqual(line);
        expect(simplifyPolyline(line, 100)).toEqual([line[0], line[5]]);
    });
});
