import { describe, expect, it } from 'vitest';
import { GeoPolygon } from '@/domain/geo-polygon';

const square = (min: number, max: number): [number, number][] => [
    [min, min],
    [max, min],
    [max, max],
    [min, max],
];

describe('GeoPolygon', () => {
    const polygon = GeoPolygon.create([square(0, 10), square(4, 6)]);

    it('treats inner rings as holes (even-odd)', () => {
        expect(polygon.contains([2, 2])).toBe(true);
        expect(polygon.contains([5, 5])).toBe(false);
        expect(polygon.contains([11, 5])).toBe(false);
    });

    it('computes the extent', () => {
        expect(polygon.extent).toEqual({ minLon: 0, minLat: 0, maxLon: 10, maxLat: 10 });
    });

    it.each([
        ['inside', { minLon: 1, minLat: 1, maxLon: 3, maxLat: 3 }, true],
        ['crossing the outer boundary', { minLon: 9, minLat: 1, maxLon: 11, maxLat: 3 }, false],
        ['around the hole', { minLon: 3, minLat: 3, maxLon: 7, maxLat: 7 }, false],
        ['touching the hole', { minLon: 1, minLat: 1, maxLon: 4, maxLat: 4.5 }, false],
        ['outside', { minLon: 11, minLat: 11, maxLon: 12, maxLat: 12 }, false],
    ])('contains a box %s: %s', (_, box, expected) => {
        expect(polygon.containsBox(box)).toBe(expected);
    });

    it('rejects polygons without a ring', () => {
        expect(() => GeoPolygon.create([[[0, 0]]])).toThrow();
    });
});
