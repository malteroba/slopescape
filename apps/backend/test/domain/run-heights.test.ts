import { describe, expect, it } from 'vitest';
import { RunHeights } from '@/domain/run-heights';

const point = (lat: number, elevationM?: number): { lon: number; lat: number; elevationM?: number } => ({
    lon: 10,
    lat,
    ...(elevationM !== undefined && { elevationM }),
});

describe('RunHeights (ADR-0054)', () => {
    it('finds the height above which a share of the length lies', () => {
        const heights = new RunHeights();
        // evenly from 1000 to 2000 m
        heights.add([[point(47, 1000), point(47.01, 2000)]]);
        expect(heights.elevationExceededBy(0.705)).toBe(1290);
        // as long again, flat at the bottom
        heights.add([[point(47, 1005), point(47.01, 1005)]]);
        expect(heights.elevationExceededBy(0.7)).toBe(1000);
        expect(heights.elevationExceededBy(0.2525)).toBe(1490);
    });

    it('is unknown without elevations', () => {
        const heights = new RunHeights();
        heights.add([[point(47), point(47.01, 2000)], [point(47, 1000)], [point(47, 1000), point(47, 1200)]]);
        expect(heights.elevationExceededBy(0.7)).toBeUndefined();
    });
});
