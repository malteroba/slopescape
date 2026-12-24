import { describe, expect, it } from 'vitest';
import type { Point2 } from '@/domain/shared/point';
import { type CableProfileOptions, cableProfile } from '@/domain/ski/cable-profile';

const options: CableProfileOptions = { stationHeight: 10, minPylonHeight: 8, maxPylonHeight: 30, clearance: 5, spacing: 1 };
const line = (...xs: number[]): Point2[] => xs.map((x) => ({ x, z: 0 }));
const flat = (): number => 100;

/** Height of the cable at `x`, interpolated between the nodes. */
function cableAt(points: Point2[], tops: number[], x: number): number {
    const i = Math.max(points.findIndex((p) => p.x >= x) - 1, 0);
    const t = (x - points[i]!.x) / (points[i + 1]!.x - points[i]!.x);
    return tops[i]! + (tops[i + 1]! - tops[i]!) * t;
}

describe('cableProfile', () => {
    it('hangs the cable at station height at the ends and at the minimum pylon height in between on flat ground', () => {
        expect(cableProfile(line(0, 50, 100), flat, options)).toEqual([110, 108, 110]);
    });

    it('raises pylons until the cable clears a ridge', () => {
        // a 20 m high ridge around x = 75
        const ground = ({ x }: Point2): number => 100 + Math.max(0, 20 - Math.abs(x - 75));
        const points = line(0, 50, 100, 150);
        const tops = cableProfile(points, ground, options);

        for (let x = 0; x <= 150; x++) expect(cableAt(points, tops, x) - ground({ x, z: 0 })).toBeGreaterThanOrEqual(5 - 0.01);
        expect(tops[0]).toBe(110);
        expect(tops[3]).toBe(110);
    });

    it('keeps pylons within the maximum height even if the cable then touches the ground', () => {
        const wall = ({ x }: Point2): number => (x > 40 && x < 60 ? 200 : 100);
        const tops = cableProfile(line(0, 30, 70, 100), wall, options);

        expect(tops[1]).toBe(130);
        expect(tops[2]).toBe(130);
    });

    it('raises a pylon next to a station on its own to make up for the station', () => {
        // ground rises towards the pylon at x = 100: the station at x = 0 cannot be raised
        const ground = ({ x }: Point2): number => (x > 80 && x < 100 ? 120 : 100);
        const points = line(0, 100, 200);
        const tops = cableProfile(points, ground, options);

        expect(tops[1]! - 100).toBeGreaterThan(8);
        for (let x = 0; x <= 200; x++) expect(cableAt(points, tops, x) - ground({ x, z: 0 })).toBeGreaterThanOrEqual(5 - 0.01);
    });
});
