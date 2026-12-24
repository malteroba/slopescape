import { describe, expect, it } from 'vitest';
import type { ProfilePoint } from '@/domain/feature-info/elevation-profile';
import { longestDescent } from '@/domain/ski/run-descent';

const p = (x: number, z: number, h: number): ProfilePoint => ({ x, z, h });

describe('longestDescent (FR-FEAT-008)', () => {
    it('measures a single piece along the slope', () => {
        const descent = longestDescent([[p(0, 0, 100), p(300, 0, 0), p(300, 400, -100)]], 150)!;

        expect(descent.slopeLengthM).toBeCloseTo(Math.hypot(300, 100) + Math.hypot(400, 100));
        expect(descent.horizontalLengthM).toBeCloseTo(700);
        expect(descent.climbAndDropM).toBeCloseTo(200);
        expect(descent.topM).toBe(100);
        expect(descent.bottomM).toBe(-100);
    });

    it('takes the longer branch where a run forks instead of the sum of both', () => {
        const trunk = [p(0, 0, 300), p(0, 1000, 200)];
        const short = [p(0, 1000, 200), p(200, 1200, 100)];
        const long = [p(0, 1000, 200), p(-500, 1500, 0)];

        const descent = longestDescent([trunk, short, long], 150)!;

        expect(descent.horizontalLengthM).toBeCloseTo(1000 + Math.hypot(500, 500));
        expect(descent.topM).toBe(300);
        expect(descent.bottomM).toBe(0);
    });

    it('continues where the next piece starts at the same point, in whatever order they come', () => {
        const upper = [p(0, 0, 200), p(0, 600, 100)];
        const lower = [p(0, 600, 100), p(0, 1000, 0)];
        const branch = [p(0, 600, 100), p(200, 600, 80)];

        for (const pieces of [
            [upper, lower, branch],
            [lower, upper, branch],
            [branch, lower, upper],
        ]) {
            const descent = longestDescent(pieces, 150)!;
            expect(descent.horizontalLengthM).toBeCloseTo(1000);
            expect(descent.path).toEqual([p(0, 0, 200), p(0, 600, 100), p(0, 1000, 0)]);
        }
    });

    it('keeps the length of a loop that another piece touches', () => {
        const loop = [p(0, 0, 100), p(500, 0, 80), p(500, 500, 60), p(0, 0, 100)];
        const access = [p(0, 0, 100), p(-100, 0, 100)];

        expect(longestDescent([loop, access], 150)!.horizontalLengthM).toBeGreaterThan(1700);
    });

    it('splits a piece where another one joins it in the middle', () => {
        const main = [p(0, 0, 100), p(200, 0, 0)];
        const side = [p(100, 100, 150), p(100, 0, 50)];

        const descent = longestDescent([main, side], 150)!;

        // down the side piece, then the lower half of the main piece
        expect(descent.slopeLengthM).toBeCloseTo(Math.hypot(100, 100) + Math.hypot(100, 50));
        expect(descent.topM).toBe(150);
    });

    it('bridges gaps up to the join distance and counts them', () => {
        const upper = [p(0, 0, 200), p(0, 500, 100)];
        const lower = [p(0, 560, 90), p(0, 1000, 0)];

        expect(longestDescent([upper, lower], 150)!.horizontalLengthM).toBeCloseTo(1000);
        expect(longestDescent([upper, lower], 50)!.horizontalLengthM).toBeCloseTo(500);
    });

    it('rides every piece downhill, whatever way it was mapped', () => {
        const descent = longestDescent([[p(0, 0, 0), p(0, 100, 50)]], 150)!;

        expect(descent.topM).toBe(50);
        expect(descent.horizontalLengthM).toBeCloseTo(100);
    });

    it('gives the way from top to bottom across joins, whatever way the pieces were mapped', () => {
        const upper = [p(0, 500, 100), p(0, 0, 200)];
        const lower = [p(0, 560, 90), p(0, 1000, 0)];

        expect(longestDescent([upper, lower], 150)!.path).toEqual([p(0, 0, 200), p(0, 500, 100), p(0, 560, 90), p(0, 1000, 0)]);
    });

    it('has no descent without a piece of two points', () => {
        expect(longestDescent([], 150)).toBeUndefined();
        expect(longestDescent([[p(0, 0, 0)]], 150)).toBeUndefined();
    });
});
