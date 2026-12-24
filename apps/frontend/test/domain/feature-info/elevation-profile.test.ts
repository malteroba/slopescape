import { describe, expect, it } from 'vitest';
import { elevationAt, elevationProfile, gradientAt } from '@/domain/feature-info/elevation-profile';

describe('elevationProfile (FR-FEAT-021)', () => {
    it('measures the distance along the slope', () => {
        const path = [
            { x: 0, z: 0, h: 100 },
            { x: 40, z: 0, h: 70 },
            { x: 40, z: 80, h: 10 },
        ];

        expect(elevationProfile(path, 'metric')).toEqual({
            points: [
                { distanceM: 0, elevationM: 100 },
                { distanceM: 50, elevationM: 70 },
                { distanceM: 150, elevationM: 10 },
            ],
            units: 'metric',
        });
    });

    it('thins out a long path and keeps its ends', () => {
        const path = Array.from({ length: 1001 }, (_, i) => ({ x: i * 4, z: 0, h: 5000 - i * 3 }));

        const { points } = elevationProfile(path, 'metric')!;

        expect(points).toHaveLength(100);
        expect(points[0]).toEqual({ distanceM: 0, elevationM: 5000 });
        expect(points.at(-1)!.distanceM).toBeCloseTo(5000);
        expect(points.at(-1)!.elevationM).toBeCloseTo(2000);
    });

    it('has no profile without a length', () => {
        expect(elevationProfile([], 'metric')).toBeUndefined();
        expect(
            elevationProfile(
                [
                    { x: 0, z: 0, h: 1 },
                    { x: 0, z: 0, h: 1 },
                ],
                'metric'
            )
        ).toBeUndefined();
    });

    it('interpolates between its points and ends at them', () => {
        const points = [
            { distanceM: 0, elevationM: 200 },
            { distanceM: 100, elevationM: 100 },
        ];

        expect([-5, 0, 25, 100, 120].map((at) => elevationAt(points, at))).toEqual([200, 200, 175, 100, 100]);
    });

    it('gives the gradient over the horizontal run, negative uphill', () => {
        // 3-4-5 triangles: 100 m along the slope, 60 m down; then 100 m level; then 100 m with 60 m up
        const points = [
            { distanceM: 0, elevationM: 100 },
            { distanceM: 100, elevationM: 40 },
            { distanceM: 200, elevationM: 40 },
            { distanceM: 300, elevationM: 100 },
        ];

        expect(gradientAt(points, 50)).toBeCloseTo(0.75);
        expect(gradientAt(points, 0)).toBeCloseTo(0.75);
        expect(gradientAt(points, 150)).toBe(0);
        expect(gradientAt(points, 300)).toBeCloseTo(-0.75);
    });

    it('takes the whole profile where it is shorter than the window', () => {
        const points = [
            { distanceM: 0, elevationM: 6 },
            { distanceM: 10, elevationM: 0 },
        ];

        expect(gradientAt(points, 5)).toBeCloseTo(0.75);
    });
});
