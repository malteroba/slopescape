import { describe, expect, it } from 'vitest';
import type { FeatureTarget } from '@/domain/feature-info';
import { type ScreenPoint, pickTarget } from '@/domain/feature-picking';
import type { Vec3 } from '@/domain/geo';

/** Top view for the tests: x/z are screen pixels, the depth is 1000 − y, one pixel per metre. */
const toScreen = (p: Vec3): ScreenPoint => ({ x: p.x, y: p.z, depth: 1000 - p.y, pxPerM: 1 });

const target = (id: string, kind: 'lift' | 'run', line: Vec3[], pickHalfWidthM = 0): FeatureTarget => ({
    id,
    info: { kind, title: id, subtitle: '', category: '', colors: [], facts: [] },
    lines: [line],
    lineColors: [0],
    pickLines: [line],
    pickHalfWidthM,
});

const horizontal = (z: number, y = 0): Vec3[] => [
    { x: 0, y, z },
    { x: 100, y, z },
];

describe('pickTarget (FR-FEAT-008)', () => {
    it('picks the nearest line within the tolerance and the point on it', () => {
        const targets = [target('a', 'run', horizontal(50)), target('b', 'run', horizontal(56))];

        const pick = pickTarget(targets, toScreen, { x: 40, y: 54 }, 8);

        expect(pick?.target.id).toBe('b');
        expect(pick?.point).toEqual({ x: 40, y: 0, z: 56 });
    });

    it('picks nothing beyond the tolerance', () => {
        expect(pickTarget([target('a', 'run', horizontal(50))], toScreen, { x: 40, y: 60 }, 8)).toBeUndefined();
    });

    it('prefers lifts to nearer runs', () => {
        const targets = [target('run', 'run', horizontal(50)), target('lift', 'lift', horizontal(56))];

        expect(pickTarget(targets, toScreen, { x: 40, y: 50 }, 8)?.target.id).toBe('lift');
    });

    it('widens the line by the band of the target, e.g. the space between two cables', () => {
        const lift = target('lift', 'lift', horizontal(50), 10);

        expect(pickTarget([lift], toScreen, { x: 40, y: 67 }, 8)?.target.id).toBe('lift');
        expect(pickTarget([lift], toScreen, { x: 40, y: 69 }, 8)).toBeUndefined();
    });

    it('ignores lines hidden behind the terrain under the pointer', () => {
        // the line lies 1000 m from the camera, the ground under the pointer 500 m
        const run = target('run', 'run', horizontal(50));

        expect(pickTarget([run], toScreen, { x: 40, y: 50, groundDepth: 500 }, 8)).toBeUndefined();
        expect(pickTarget([run], toScreen, { x: 40, y: 50, groundDepth: 990 }, 8)?.target.id).toBe('run');
    });

    it('skips points behind the camera', () => {
        const behind = (p: Vec3): ScreenPoint | undefined => (p.x > 50 ? undefined : toScreen(p));

        expect(pickTarget([target('a', 'run', horizontal(50))], behind, { x: 40, y: 50 }, 8)).toBeUndefined();
    });
});
