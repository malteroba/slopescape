import { describe, expect, it } from 'vitest';
import type { SkiLift } from '@/domain/map-data/ski-feature';
import type { Vec3 } from '@/domain/shared/geo';
import { type LiftVehicles, PLACE_SIZE, buildLiftVehicles, placeVehicles } from '@/domain/ski/lift-vehicles';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { rampGrid } from '~/fakes/fake-ports';

const model = buildTerrainModel(rampGrid({ minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 }), new HypsometricPalette());
const style = DEFAULT_RENDERING_STYLE.lifts;

/** Two cables 4 m apart, 1000 m from west to east, at a height of 1500 m; the right-hand one lies south (+z). */
const cable = (z: number, from = -500, to = 500): Vec3[] => [
    { x: from, y: 1500, z },
    { x: to, y: 1500, z },
];
const cables: [Vec3[], Vec3[]] = [cable(-2), cable(2)];
const lift = (more: Partial<SkiLift> = {}): SkiLift => ({ kind: 'lift', liftType: 'chair_lift', lines: [[]], ...more });

interface Place {
    x: number;
    y: number;
    z: number;
    dx: number;
    dz: number;
}
function placesAt(vehicles: LiftVehicles, seconds: number): Place[] {
    const out = new Float32Array(vehicles.count * PLACE_SIZE);
    const count = placeVehicles(vehicles, seconds, out);
    return Array.from({ length: count }, (_, i) => {
        const [x, y, z, dx, dz] = out.subarray(i * PLACE_SIZE, (i + 1) * PLACE_SIZE);
        return { x: x!, y: y!, z: z!, dx: dx!, dz: dz! };
    });
}

describe('buildLiftVehicles (FR-FEAT-023)', () => {
    it('spreads chairs evenly by capacity and occupancy, at the speed of the ride time', () => {
        // 1000 m in 200 s = 5 m/s; 6 persons every 7.2 s = 36 m apart
        const [chairs, ...rest] = buildLiftVehicles(lift({ occupancy: 6, capacity: 3000, durationS: 200 }), cables, model, style);

        expect(rest).toEqual([]);
        expect(chairs).toMatchObject({ motion: 'loop', maxDistance: style.vehicleDistance });
        expect(chairs!.speedMps).toBeCloseTo(5);
        const loopM = chairs!.distances[0]!.at(-1)!;
        expect(loopM).toBeGreaterThan(2000);
        expect(chairs!.count).toBe(Math.round(loopM / 36));
    });

    it('takes typical values without OSM details, slower for small chairs than for large or detachable ones', () => {
        const speed = (more: Partial<SkiLift>): number => buildLiftVehicles(lift(more), cables, model, style)[0]!.speedMps;

        expect(speed({})).toBe(2.5);
        expect(speed({ occupancy: 8 })).toBe(5);
        expect(speed({ detachable: true })).toBe(5);
        expect(speed({ occupancy: 6, detachable: false })).toBe(2.5);
        // a wrong ride time does not make it race
        expect(speed({ durationS: 10 })).toBe(12);
    });

    it('gives combined lifts chairs and gondolas in turn', () => {
        const [chairs, gondolas] = buildLiftVehicles(lift({ liftType: 'mixed_lift' }), cables, model, style);

        expect(gondolas!.count).toBe(chairs!.count);
        const [first, second] = placesAt(chairs!, 0);
        expect(placesAt(gondolas!, 0)[0]!.x).toBeCloseTo((first!.x + second!.x) / 2, 1);
    });

    it('gives none to zip lines, empty lines, lifts outside the terrain or with a distance of 0', () => {
        const count = (l: SkiLift, c = cables, s = style): number => buildLiftVehicles(l, c, model, s).length;

        expect(count(lift())).toBe(1);
        expect(count(lift({ liftType: 'zip_line' }))).toBe(0);
        expect(count(lift(), [cable(-2, 0, 0), cable(2, 0, 0)])).toBe(0);
        expect(count(lift(), [cable(-2, 90_000, 91_000), cable(2, 90_000, 91_000)])).toBe(0);
        expect(count(lift(), cables, { ...style, vehicleDistance: 0 })).toBe(0);
    });

    it('hangs the vehicles below the cable, clear of the ground', () => {
        for (const liftType of ['chair_lift', 'gondola', 'cable_car']) {
            const [vehicles] = buildLiftVehicles(lift({ liftType, occupancy: 200 }), cables, model, style);
            const ys = vehicles!.mesh.positions.filter((_, i) => i % 3 === 1);

            expect(Math.max(...ys)).toBe(0);
            expect(-Math.min(...ys)).toBeLessThan(style.cableClearance);
        }
    });
});

describe('placeVehicles (FR-FEAT-023)', () => {
    it('runs up on the right-hand and down on the left-hand cable, facing the way of travel', () => {
        const [chairs] = buildLiftVehicles(lift({ durationS: 200 }), cables, model, style);
        const places = placesAt(chairs!, 0);
        const up = places.filter((p) => p.z === 2);
        const down = places.filter((p) => p.z === -2);

        expect(up.length + down.length).toBeGreaterThan(places.length - 4);
        expect(up.every((p) => p.dx === 1)).toBe(true);
        expect(down.every((p) => p.dx === -1)).toBe(true);
        expect(places.every((p) => p.y === 1500)).toBe(true);

        const [before, after] = [places[1]!, placesAt(chairs!, 2)[1]!];
        expect(after.x - before.x).toBeCloseTo(10, 2);
    });

    it('turns around the wheels outside the stations and comes back to the start after a round', () => {
        const [chairs] = buildLiftVehicles(lift(), cables, model, style);
        const roundS = chairs!.distances[0]!.at(-1)! / chairs!.speedMps;
        const xs = Array.from({ length: 4000 }, (_, i) => placesAt(chairs!, (i / 4000) * roundS)[0]!.x);

        // half the cable distance beyond both stations
        expect(Math.max(...xs)).toBeCloseTo(502, 0);
        expect(Math.min(...xs)).toBeCloseTo(-502, 0);
        expect(placesAt(chairs!, roundS)[0]!.x).toBeCloseTo(placesAt(chairs!, 0)[0]!.x, 1);
    });

    it('lets the two cabins of a cable car wait at the stations and pass each other half way', () => {
        const [built] = buildLiftVehicles(lift({ liftType: 'cable_car', durationS: 100 }), cables, model, style);
        const cabins = { ...built!, phase: 0 };
        const rideS = (1000 * 1.2) / cabins.speedMps;
        const xs = (seconds: number): number[] => placesAt(cabins, seconds).map((p) => p.x);

        expect(cabins.count).toBe(2);
        expect(xs(0)).toEqual([-500, 500]);
        expect(xs(25)).toEqual([-500, 500]);
        expect(xs(25 + rideS / 2)[0]).toBeCloseTo(0, 1);
        expect(xs(25 + rideS / 2)[1]).toBeCloseTo(0, 1);
        expect(xs(25 + rideS + 10)).toEqual([500, -500]);
        // never backwards, never jumping
        const ride = Array.from({ length: 101 }, (_, i) => xs(25 + (i / 100) * rideS)[0]!);
        const steps = ride.slice(1).map((x, i) => x - ride[i]!);
        expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
        expect(Math.max(...steps)).toBeLessThan((cabins.speedMps * rideS) / 100 + 0.1);
        expect(placesAt(cabins, 40).every((p) => p.dx === 1)).toBe(true);
    });

    it('leaves out vehicles outside the terrain', () => {
        const { max } = model.bounds;
        const [chairs] = buildLiftVehicles(lift(), [cable(-2, max.x - 500, max.x + 500), cable(2, max.x - 500, max.x + 500)], model, style);
        const places = placesAt(chairs!, 0);

        expect(places.length).toBeGreaterThan(0);
        expect(places.length).toBeLessThan(chairs!.count * 0.6);
        expect(places.every((p) => p.x <= max.x)).toBe(true);
    });
});
