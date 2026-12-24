import { describe, expect, it } from 'vitest';
import { GLIDE_TIME_S, type PanSample, glide, grabPanShift, isGlideOver, releaseVelocity } from '@/domain/view/grab-pan';

describe('grabPanShift (FR-CAM-003)', () => {
    const grab = { x: 100, y: 500, z: -200 };

    it('shifts the view so that the grabbed point lies on the pointer ray again', () => {
        const origin = { x: 0, y: 1500, z: 0 };
        const direction = { x: 0.3, y: -1, z: 0.4 };
        const shift = grabPanShift(grab, origin, direction, 10_000)!;

        // the same ray from the shifted camera passes through the grabbed point
        const t = (grab.y - origin.y) / direction.y;
        expect(origin.x + shift.x + t * direction.x).toBeCloseTo(grab.x, 6);
        expect(origin.z + shift.z + t * direction.z).toBeCloseTo(grab.z, 6);
    });

    it('does not move for a ray pointing away from the plane of the grabbed point', () => {
        expect(grabPanShift(grab, { x: 0, y: 1500, z: 0 }, { x: 1, y: 0.1, z: 0 }, 10_000)).toBeUndefined();
        expect(grabPanShift(grab, { x: 0, y: 1500, z: 0 }, { x: 1, y: 0, z: 0 }, 10_000)).toBeUndefined();
    });

    it('does not move for a ray meeting the plane farther than the reach (near the horizon)', () => {
        const direction = { x: 1, y: -0.01, z: 0 };
        expect(grabPanShift(grab, { x: 0, y: 1500, z: 0 }, direction, 10_000)).toBeUndefined();
        expect(grabPanShift(grab, { x: 0, y: 1500, z: 0 }, direction, 200_000)).toBeDefined();
    });
});

describe('releaseVelocity', () => {
    const samples: PanSample[] = [
        { timeMs: 0, x: 0, z: 0 },
        { timeMs: 100, x: 10, z: 0 },
        { timeMs: 150, x: 60, z: -20 },
        { timeMs: 200, x: 110, z: -40 },
    ];

    it('measures the speed over the last moves before the release', () => {
        const velocity = releaseVelocity(samples, 210);
        // 100 m east and 40 m north within 100 ms
        expect(velocity.x).toBeCloseTo(1000, 6);
        expect(velocity.z).toBeCloseTo(-400, 6);
    });

    it('is zero when the pointer rested before the release', () => {
        expect(releaseVelocity(samples, 400)).toEqual({ x: 0, z: 0 });
    });

    it('is zero without a move', () => {
        expect(releaseVelocity([{ timeMs: 0, x: 0, z: 0 }], 10)).toEqual({ x: 0, z: 0 });
    });
});

describe('glide', () => {
    it('slows down exponentially and travels the same distance in one step or many', () => {
        const start = { x: 300, z: -400 };
        const once = glide(start, 0.5);
        let velocity = start;
        let x = 0;
        for (let k = 0; k < 50; k++) {
            const step = glide(velocity, 0.01);
            x += step.shift.x;
            velocity = step.velocity;
        }
        expect(x).toBeCloseTo(once.shift.x, 6);
        expect(velocity.x).toBeCloseTo(once.velocity.x, 6);
        expect(once.velocity.x).toBeCloseTo(300 * Math.exp(-0.5 / GLIDE_TIME_S), 6);
        // the whole glide travels speed × time constant
        expect(glide(start, 1000).shift.z).toBeCloseTo(-400 * GLIDE_TIME_S, 6);
    });

    it('ends when the speed is small compared to the camera distance', () => {
        expect(isGlideOver({ x: 30, z: 40 }, 1000)).toBe(false);
        expect(isGlideOver({ x: 3, z: 4 }, 1000)).toBe(true);
    });
});
