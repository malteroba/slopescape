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
        expect(cableProfile(line(0, 50, 100), flat, options)).toEqual({ points: line(0, 50, 100), tops: [110, 108, 110] });
    });

    it('raises pylons until the cable clears a ridge', () => {
        // a 20 m high ridge around x = 75
        const ground = ({ x }: Point2): number => 100 + Math.max(0, 20 - Math.abs(x - 75));
        const points = line(0, 50, 100, 150);
        const { tops } = cableProfile(points, ground, options);

        for (let x = 0; x <= 150; x++) expect(cableAt(points, tops, x) - ground({ x, z: 0 })).toBeGreaterThanOrEqual(5 - 0.01);
        expect(tops[0]).toBe(110);
        expect(tops[3]).toBe(110);
    });

    it('keeps pylons within the maximum height even if the cable then touches the ground', () => {
        const wall = ({ x }: Point2): number => (x > 40 && x < 60 ? 200 : 100);
        const { tops } = cableProfile(line(0, 30, 70, 100), wall, options);

        expect(tops[1]).toBe(130);
        expect(tops[2]).toBe(130);
    });

    it('raises a pylon next to a station on its own to make up for the station', () => {
        // ground rises towards the pylon at x = 100: the station at x = 0 cannot be raised
        const ground = ({ x }: Point2): number => (x > 80 && x < 100 ? 120 : 100);
        const points = line(0, 100, 200);
        const { tops } = cableProfile(points, ground, options);

        expect(tops[1]! - 100).toBeGreaterThan(8);
        for (let x = 0; x <= 200; x++) expect(cableAt(points, tops, x) - ground({ x, z: 0 })).toBeGreaterThanOrEqual(5 - 0.01);
    });

    it('adds pylons where OSM has none and the cable would run through the ground', () => {
        // a 100 m high dome between two stations, as at the Gratl lift in Sölden
        const ground = ({ x }: Point2): number => 100 + 100 * Math.sin((Math.PI * x) / 1000);
        const stations = line(0, 1000);
        const { points, tops } = cableProfile(stations, ground, options);

        expect(points.length).toBeGreaterThan(2);
        expect([points[0], points.at(-1)]).toEqual(stations);
        for (let x = 0; x <= 1000; x++) expect(cableAt(points, tops, x) - ground({ x, z: 0 })).toBeGreaterThanOrEqual(5 - 0.01);
        points.slice(1, -1).forEach((p, i) => expect(tops[i + 1]! - ground(p)).toBeLessThanOrEqual(30 + 0.01));
    });

    it('adds no pylons to a lift with a tunnel, as at the Tunnelbahn Fleißalm in Heiligenblut', () => {
        const mountain = ({ x }: Point2): number => 100 + 100 * Math.sin((Math.PI * x) / 1000);
        const stations = line(0, 1000);

        expect(cableProfile(stations, mountain, { ...options, fillLongSpans: true, tunnel: true }).points).toEqual(stations);
    });

    it('adds no pylons to a cable that clears the ground, however long its span', () => {
        const valley = ({ x }: Point2): number => 100 - 50 * Math.sin((Math.PI * x) / 1000);

        expect(cableProfile(line(0, 1000), valley, options).points).toEqual(line(0, 1000));
    });

    it('fills spans over 300 m evenly with pylons, for lifts that never have such spans', () => {
        const fill = { ...options, fillLongSpans: true };

        expect(cableProfile(line(0, 300, 800), flat, fill).points.map((p) => p.x)).toEqual([0, 300, 425, 550, 675, 800]);
        expect(cableProfile(line(0, 300, 800), flat, options).points.map((p) => p.x)).toEqual([0, 300, 800]);
    });
});
