import { describe, expect, it } from 'vitest';
import { compassDirection, headingDegrees } from '@/domain/view/compass';

/** A view from above the origin towards (x, z); x = east, z = south. */
const looking = (x: number, z: number): number => headingDegrees({ cameraPosition: { x: 0, y: 500, z: 0 }, target: { x, y: 0, z } });

describe('compass (FR-CAM-010)', () => {
    it.each([
        [0, -100, 0],
        [100, -100, 45],
        [100, 0, 90],
        [0, 100, 180],
        [-100, 0, 270],
    ])('looking to x %d, z %d is a heading of %d°', (x, z, heading) => {
        expect(looking(x, z)).toBeCloseTo(heading);
    });

    it('takes a view straight down as north, and stays below 360°', () => {
        expect(looking(0, 0)).toBe(0);
        expect(looking(-1e-20, -100)).toBeLessThan(360);
    });

    it('names the nearest direction', () => {
        expect(compassDirection(0)).toBe('north');
        expect(compassDirection(22)).toBe('north');
        expect(compassDirection(23)).toBe('north-east');
        expect(compassDirection(270)).toBe('west');
        expect(compassDirection(350)).toBe('north');
    });
});
