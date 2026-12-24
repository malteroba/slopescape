import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/domain/shared/geo';
import { approach, centreShift } from '@/domain/view/centre-view';

const area = { left: 0, right: 400, top: 100, bottom: 300 };
const origin: Vec3 = { x: 0, y: 1000, z: 0 };
/** Looks north (-z); a pixel lower on the screen looks steeper down, the horizon is at y = 150. */
const rayThrough = (x: number, y: number): { origin: Vec3; direction: Vec3 } => ({
    origin,
    direction: { x: (x - 200) / 100, y: -(y - 150) / 100, z: -1 },
});

describe('centreShift (FR-CAM-009)', () => {
    it('puts the point in the centre of the visible area', () => {
        // the centre (200, 200) falls 0.5 m per metre: it meets the ground 2000 m north
        const shift = centreShift({ x: 300, y: 0, z: -500 }, area, 0, 1e6, rayThrough)!;

        expect(shift.x).toBeCloseTo(300);
        expect(shift.z).toBeCloseTo(1500);
    });

    it('puts the foot of a flag lower', () => {
        const shift = centreShift({ x: 0, y: 0, z: 0 }, area, 50, 1e6, rayThrough)!;

        expect(shift.z).toBeCloseTo(1000);
    });

    it('takes a lower place where the centre looks at the sky or too far away', () => {
        const flat = { ...area, top: 0, bottom: 250 };

        expect(centreShift({ x: 0, y: 0, z: 0 }, flat, 0, 1e6, rayThrough)!.z).toBeGreaterThan(1000);
        expect(centreShift({ x: 0, y: 0, z: 0 }, flat, 0, 1500, rayThrough)!.z).toBeCloseTo(1000);
    });

    it('is undefined where the whole area looks at the sky', () => {
        expect(centreShift({ x: 0, y: 0, z: 0 }, { ...area, top: 0, bottom: 140 }, 0, 1e6, rayThrough)).toBeUndefined();
    });
});

describe('approach', () => {
    it('comes as far in one step as in many', () => {
        const once = approach({ x: 100, z: -50 }, 0.3);
        let left = 100;
        for (let i = 0; i < 30; i++) left -= approach({ x: left, z: 0 }, 0.01).x;

        expect(100 - left).toBeCloseTo(once.x);
        expect(once.z).toBeCloseTo(-once.x / 2);
    });
});
