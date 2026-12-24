import { describe, expect, it } from 'vitest';
import { MIN_NEAR_M, NEAR_PER_HEIGHT, depthRange } from '@/domain/view/depth-range';

const bounds = { min: { x: -5000, y: 1000, z: -5000 }, max: { x: 5000, y: 2500, z: 5000 } };

describe('depthRange', () => {
    it('puts the near plane at a fraction of the height above the ground', () => {
        expect(depthRange({ x: 0, y: 6000, z: 0 }, 1500, bounds).near).toBe(4500 * NEAR_PER_HEIGHT);
    });

    it('keeps a minimum near plane close to the ground', () => {
        expect(depthRange({ x: 0, y: 1505, z: 0 }, 1500, bounds).near).toBe(MIN_NEAR_M);
    });

    it('reaches beyond the farthest corner of the terrain', () => {
        const { far } = depthRange({ x: 5000, y: 2600, z: 5000 }, 2500, bounds);

        expect(far).toBeGreaterThan(Math.hypot(10_000, 1600, 10_000));
        expect(far).toBeLessThan(Math.hypot(10_000, 1600, 10_000) * 1.1);
    });
});
