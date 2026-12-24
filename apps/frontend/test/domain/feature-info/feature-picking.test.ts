import { describe, expect, it } from 'vitest';
import type { FeatureKind, FeatureTarget } from '@/domain/feature-info/feature-info';
import { type ScreenPoint, pickTarget } from '@/domain/feature-info/feature-picking';
import type { Vec3 } from '@/domain/shared/geo';

/** Top view for the tests: x/z are screen pixels, the depth is 1000 − y, one pixel per metre. */
const toScreen = (p: Vec3): ScreenPoint => ({ x: p.x, y: p.z, depth: 1000 - p.y, pxPerM: 1 });

const target = (id: string, kind: FeatureKind, line: Vec3[], pickHalfWidthM = 0): FeatureTarget => ({
    id,
    info: { kind, icon: 'run', title: id, subtitle: '', category: '', colors: [], facts: [] },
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

    it('picks a point by a circle of its band, restaurants before lifts', () => {
        const point = { x: 40, y: 0, z: 50 };
        const restaurant = target('restaurant', 'restaurant', [point, point], 15);
        const lift = target('lift', 'lift', horizontal(50));

        expect(pickTarget([lift, restaurant], toScreen, { x: 40, y: 72 }, 8)?.target.id).toBe('restaurant');
        expect(pickTarget([restaurant], toScreen, { x: 60, y: 50 }, 8)?.point).toEqual(point);
        expect(pickTarget([restaurant], toScreen, { x: 64, y: 50 }, 8)).toBeUndefined();
    });

    it('puts the flag on a fixed anchor when the target has one', () => {
        const point = { x: 40, y: 0, z: 50 };
        const anchor = { x: 45, y: 10, z: 55 };
        const restaurant = { ...target('restaurant', 'restaurant', [point, point], 15), flagAnchor: anchor };

        expect(pickTarget([restaurant], toScreen, { x: 30, y: 50 }, 8)?.point).toEqual(anchor);
    });

    it('picks an area anywhere inside the screen hull of its corners and puts the flag on its anchor', () => {
        const anchor = { x: 250, y: 10, z: 250 };
        const house: FeatureTarget = {
            ...target('restaurant', 'restaurant', [anchor, anchor], 0),
            pickAreas: [
                {
                    corners: [
                        { x: 200, y: 0, z: 200 },
                        { x: 300, y: 0, z: 200 },
                        { x: 300, y: 0, z: 300 },
                        { x: 200, y: 0, z: 300 },
                        { x: 250, y: 10, z: 250 },
                    ],
                    anchor,
                },
            ],
        };

        expect(pickTarget([house], toScreen, { x: 210, y: 290 }, 8)?.point).toEqual(anchor);
        expect(pickTarget([house], toScreen, { x: 320, y: 290 }, 8)).toBeUndefined();
        // behind the terrain under the pointer
        expect(pickTarget([house], toScreen, { x: 210, y: 290, groundDepth: 500 }, 8)).toBeUndefined();
    });

    it('picks a pin before the lines of its kind, and reports it', () => {
        const pinPoint = { x: 40, y: 0, z: 70 };
        const lift = { ...target('lift', 'lift', horizontal(50)), pickPins: [{ position: pinPoint, title: 'Uga – Top station' }] };
        const other = target('other', 'lift', horizontal(64));

        const pick = pickTarget([other, lift], toScreen, { x: 40, y: 64 }, 8);

        expect(pick).toEqual({ target: lift, point: pinPoint, onPin: true, title: 'Uga – Top station' });
        expect(pickTarget([lift], toScreen, { x: 40, y: 91 }, 8)).toBeUndefined();
    });

    it('picks a fanned-out pin where it is drawn, beside its point', () => {
        const pinPoint = { x: 40, y: 0, z: 70 };
        const a = { ...target('a', 'restaurant', horizontal(200)), pickPins: [{ position: pinPoint }] };
        const b = { ...target('b', 'restaurant', horizontal(200)), pickPins: [{ position: pinPoint }] };
        const shift = (id: string): number => (id === 'a' ? -14 : 14);

        expect(pickTarget([a, b], toScreen, { x: 26, y: 70 }, 0, shift)?.target.id).toBe('a');
        expect(pickTarget([a, b], toScreen, { x: 54, y: 70 }, 0, shift)?.target.id).toBe('b');
    });

    it("picks a lift station's pin standing in a restaurant's house, beside the restaurant's pin", () => {
        const roof = { x: 250, y: 10, z: 250 };
        const corners = [
            { x: 200, y: 0, z: 200 },
            { x: 300, y: 0, z: 200 },
            { x: 300, y: 0, z: 300 },
            { x: 200, y: 0, z: 300 },
        ];
        const house: FeatureTarget = {
            ...target('restaurant', 'restaurant', [roof, roof], 0),
            pickAreas: [{ corners, anchor: roof }],
            pickPins: [{ position: roof }],
        };
        const lift: FeatureTarget = {
            ...target('lift', 'lift', horizontal(900)),
            pickAreas: [{ corners, anchor: roof, title: 'Uga – Top station' }],
            pickPins: [{ position: roof, title: 'Uga – Top station' }],
        };
        const shift = (id: string): number => (id === 'lift' ? -14 : 14);

        expect(pickTarget([house, lift], toScreen, { x: 236, y: 250 }, 0, shift)).toEqual({
            target: lift,
            point: roof,
            onPin: true,
            title: 'Uga – Top station',
        });
        expect(pickTarget([house, lift], toScreen, { x: 264, y: 250 }, 0, shift)?.target.id).toBe('restaurant');
        // elsewhere in the house, the restaurant first
        expect(pickTarget([house, lift], toScreen, { x: 210, y: 210 }, 0, shift)?.target.id).toBe('restaurant');
    });
});
