import { describe, expect, it } from 'vitest';
import { flyView, isFlyInputIdle } from '@/domain/view/camera-fly';
import type { ViewBounds, ViewState } from '@/domain/view/view-state';

const BOUNDS: ViewBounds = { min: { x: -1000, y: 1000, z: -1000 }, max: { x: 1000, y: 2000, z: 1000 } };

/** Camera south of the target (+z), looking north (-z). */
const VIEW: ViewState = { target: { x: 0, y: 1500, z: 0 }, cameraPosition: { x: 0, y: 1800, z: 400 } };

describe('flyView', () => {
    it('moves forward along the ground heading, keeping the camera offset', () => {
        const next = flyView(VIEW, { forward: 1, right: 0, up: 0 }, 100, BOUNDS);
        expect(next.target).toEqual({ x: 0, y: 1500, z: -100 });
        expect(next.cameraPosition).toEqual({ x: 0, y: 1800, z: 300 });
    });

    it('strafes right relative to the heading', () => {
        const next = flyView(VIEW, { forward: 0, right: 1, up: 0 }, 100, BOUNDS);
        expect(next.target.x).toBeCloseTo(100);
        expect(next.target.z).toBeCloseTo(0);
    });

    it('follows a rotated heading', () => {
        const lookingEast: ViewState = { target: { x: 0, y: 1500, z: 0 }, cameraPosition: { x: -300, y: 1800, z: 0 } };
        const next = flyView(lookingEast, { forward: 1, right: 1, up: 0 }, Math.SQRT2 * 100, BOUNDS);
        expect(next.target.x).toBeCloseTo(100);
        expect(next.target.z).toBeCloseTo(100);
    });

    it('moves vertically for up input', () => {
        const next = flyView(VIEW, { forward: 0, right: 0, up: -1 }, 100, BOUNDS);
        expect(next.target.y).toBe(1400);
        expect(next.cameraPosition.y).toBe(1700);
    });

    it('does not move faster diagonally', () => {
        const next = flyView(VIEW, { forward: 1, right: 1, up: 0 }, 100, BOUNDS);
        expect(Math.hypot(next.target.x, next.target.z)).toBeCloseTo(100);
    });

    it('keeps the target within the bounds and the camera offset intact', () => {
        const next = flyView(VIEW, { forward: 1, right: 0, up: 1 }, 5000, BOUNDS);
        expect(next.target.z).toBe(-1000);
        expect(next.target.y).toBe(2000);
        expect(next.cameraPosition.z - next.target.z).toBe(400);
        expect(next.cameraPosition.y - next.target.y).toBe(300);
    });

    it('falls back to north when looking straight down', () => {
        const topDown: ViewState = { target: { x: 0, y: 1500, z: 0 }, cameraPosition: { x: 0, y: 3000, z: 0 } };
        expect(flyView(topDown, { forward: 1, right: 0, up: 0 }, 100, BOUNDS).target.z).toBe(-100);
    });

    it('returns the view unchanged for idle input', () => {
        expect(flyView(VIEW, { forward: 0, right: 0, up: 0 }, 100, BOUNDS)).toBe(VIEW);
    });
});

describe('isFlyInputIdle', () => {
    it('detects whether any axis is active', () => {
        expect(isFlyInputIdle({ forward: 0, right: 0, up: 0 })).toBe(true);
        expect(isFlyInputIdle({ forward: 0, right: -1, up: 0 })).toBe(false);
    });
});
