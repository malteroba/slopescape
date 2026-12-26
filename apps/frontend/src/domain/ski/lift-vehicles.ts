import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { SkiLift } from '@/domain/map-data/ski-feature';
import type { HexColor } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import { hashString } from '@/domain/shared/hash';
import type { LiftStyle } from '@/domain/style/rendering-style';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

/** The chairs or cabins of one lift and the way they take (FR-FEAT-023); plain data, placed by `placeVehicles`. */
export interface LiftVehicles {
    /** One chair or cabin hanging from the origin, facing +x. */
    mesh: SolidMesh;
    /** `loop`: evenly spread over a closed way; `shuttle`: two cabins going back and forth on a cable each. */
    motion: 'loop' | 'shuttle';
    /** The ways, xyz per point, in the local frame: the closed loop, or both cables from the bottom to the top. */
    paths: Float32Array[];
    /** Distance of every point from the start of its path, in metres. */
    distances: Float32Array[];
    count: number;
    speedMps: number;
    /** Where the movement stands at time 0, as a share of a whole round (`shuttle`) or of the spacing (`loop`). */
    phase: number;
    /** Box around all places a vehicle can be, cut to the terrain; none is shown outside. */
    min: Vec3;
    max: Vec3;
    /** Not shown, and not moving, while the camera is farther away than this (metres). */
    maxDistance: number;
}

/** Numbers per vehicle written by `placeVehicles`: x, y, z and the direction of travel (unit vector x, z). */
export const PLACE_SIZE = 5;

type VehicleKind = 'chair' | 'gondola' | 'cable-car';

/** Travel speed (m/s) and distance between vehicles (m) where OSM gives no ride time or capacity. */
const TYPICAL = {
    'fixedChair': { speedMps: 2.5, spacingM: 16, occupancy: 4 },
    'detachableChair': { speedMps: 5, spacingM: 36, occupancy: 6 },
    'gondola': { speedMps: 5.5, spacingM: 70, occupancy: 8 },
    'cable-car': { speedMps: 9, spacingM: 0, occupancy: 60 },
} as const;
/** Chairs for this many persons and more are detachable, unless OSM says otherwise. */
const DETACHABLE_FROM_OCCUPANCY = 6;
/** Limits for values computed from OSM tags, which are sometimes wrong (e.g. the capacity of both directions). */
const MIN_SPEED_MPS = 1;
const MAX_SPEED_MPS = 12;
const MIN_SPACING_M = 10;
const MAX_SPACING_M = 200;
const MAX_VEHICLES = 500;
/** Points of the half circle around the bull wheel at each station, besides its ends. */
const WHEEL_POINTS = 3;
/** Cable cars wait this long at the stations, and take this share of the way to speed up and to slow down. */
const STOP_SECONDS = 25;
const RAMP_SHARE = 0.1;
/** Deepest point of a vehicle below the cable, for the box around them. */
const MAX_HANG_M = 6;

/**
 * The vehicles of an aerial lift between the nodes of its two cables (as drawn, before cutting them to the terrain, both
 * from the bottom to the top): chairs and gondolas circulate, up on the right-hand and down on the left-hand cable; a
 * cable car has a cabin on each. Speed and spacing come from ride time, capacity and occupancy where OSM has them. A
 * combined lift has chairs and gondolas in turn. Zip lines have none.
 */
export function buildLiftVehicles(
    lift: SkiLift,
    [left, right]: readonly [readonly Vec3[], readonly Vec3[]],
    model: TerrainModel,
    style: LiftStyle
): LiftVehicles[] {
    if (left.length < 2 || length(right) === 0 || style.vehicleDistance === 0) return [];
    const kinds = vehicleKinds(lift);
    if (kinds.length === 0) return [];
    const typical = typicalOf(lift, kinds[0]!);
    const occupancy = lift.occupancy ?? typical.occupancy;
    const rideM = length(right);
    // the ride time is that of the whole lift; with several lines it cannot be shared out
    const speedMps =
        lift.durationS && lift.lines.length === 1 ? clamp(rideM / lift.durationS, MIN_SPEED_MPS, MAX_SPEED_MPS) : typical.speedMps;
    const shared = { speedMps, maxDistance: style.vehicleDistance };

    if (kinds[0] === 'cable-car') {
        const ways = [right, left].map(toPath);
        return withBox(model, {
            ...shared,
            mesh: vehicleMesh('cable-car', occupancy, style),
            motion: 'shuttle',
            paths: ways.map((way) => way.path),
            distances: ways.map((way) => way.distances),
            count: 2,
            phase: hashString(`${lift.name ?? ''}${lift.ref ?? ''}${rideM.toFixed(0)}`),
        });
    }
    const { path, distances } = toPath(loopOf(left, right));
    const loopM = distances.at(-1)!;
    const spacingM =
        lift.capacity && lift.occupancy
            ? clamp((lift.occupancy * 3600 * speedMps) / lift.capacity, MIN_SPACING_M, MAX_SPACING_M)
            : typical.spacingM;
    const perKind = clamp(Math.round(loopM / spacingM / kinds.length), 1, Math.floor(MAX_VEHICLES / kinds.length));
    return kinds.flatMap((kind, i) =>
        withBox(model, {
            ...shared,
            mesh: vehicleMesh(kind, occupancy, style),
            motion: 'loop',
            paths: [path],
            distances: [distances],
            count: perKind,
            phase: i / kinds.length,
        })
    );
}

/**
 * Writes the places of the vehicles at a time (seconds) to `out` (`PLACE_SIZE` numbers each) and returns how many there
 * are; vehicles outside the terrain are left out.
 */
export function placeVehicles(vehicles: LiftVehicles, seconds: number, out: Float32Array): number {
    const { motion, paths, distances, count, min, max } = vehicles;
    let placed = 0;
    for (let i = 0; i < count; i++) {
        const way = motion === 'shuttle' ? i : 0;
        const along = distances[way]!;
        const total = along.at(-1)!;
        let distance: number;
        if (motion === 'loop') {
            distance = (((i + vehicles.phase) / count) * total + vehicles.speedMps * seconds) % total;
        } else {
            const share = shuttleShare(vehicles, total, seconds);
            // the cabins do not turn round: they face the top station both ways, as their paths do
            distance = (i === 0 ? share : 1 - share) * total;
        }
        const path = paths[way]!;
        const s = segmentAt(along, distance);
        const [ax, ay, az] = [path[s * 3]!, path[s * 3 + 1]!, path[s * 3 + 2]!];
        const [dx, dy, dz] = [path[s * 3 + 3]! - ax, path[s * 3 + 4]! - ay, path[s * 3 + 5]! - az];
        const t = (distance - along[s]!) / (along[s + 1]! - along[s]! || 1);
        const x = ax + dx * t;
        const z = az + dz * t;
        if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
        const flat = Math.hypot(dx, dz) || 1;
        out.set([x, ay + dy * t, z, dx / flat, dz / flat], placed * PLACE_SIZE);
        placed++;
    }
    return placed;
}

/** Position of the first cabin between the bottom (0) and the top (1): wait, ride up, wait, ride down. */
function shuttleShare({ speedMps, phase }: LiftVehicles, lengthM: number, seconds: number): number {
    // speeding up and slowing down cover the ramps at half the speed on average
    const rideS = (lengthM * (1 + 2 * RAMP_SHARE)) / speedMps;
    const halfS = STOP_SECONDS + rideS;
    const time = (seconds + phase * 2 * halfS) % (2 * halfS);
    const ridden = eased(clamp(((time % halfS) - STOP_SECONDS) / rideS, 0, 1));
    return time < halfS ? ridden : 1 - ridden;
}

/** Share of the way after a share `t` of the ride time: even acceleration, even speed, even braking. */
function eased(t: number): number {
    if (t > 0.5) return 1 - eased(1 - t);
    const speed = 1 + 2 * RAMP_SHARE;
    const rampTime = (2 * RAMP_SHARE) / speed;
    return t < rampTime ? (speed * t * t) / (2 * rampTime) : speed * (t - rampTime / 2);
}

/** Index of the segment a distance lies in (binary search). */
function segmentAt(distances: Float32Array, distance: number): number {
    let low = 0;
    let high = distances.length - 2;
    while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (distances[middle]! <= distance) low = middle;
        else high = middle - 1;
    }
    return low;
}

function vehicleKinds({ liftType }: SkiLift): VehicleKind[] {
    if (liftType === 'chair_lift') return ['chair'];
    if (liftType === 'gondola') return ['gondola'];
    if (liftType === 'mixed_lift') return ['chair', 'gondola'];
    return liftType === 'cable_car' ? ['cable-car'] : [];
}

function typicalOf(lift: SkiLift, kind: VehicleKind): { speedMps: number; spacingM: number; occupancy: number } {
    if (kind !== 'chair') return TYPICAL[kind];
    // combined lifts are always detachable
    const detachable = lift.liftType === 'mixed_lift' || (lift.detachable ?? (lift.occupancy ?? 0) >= DETACHABLE_FROM_OCCUPANCY);
    return detachable ? TYPICAL.detachableChair : TYPICAL.fixedChair;
}

/** Up on the right-hand cable, half round the wheel, down on the left-hand one and half round the lower wheel. */
function loopOf(left: readonly Vec3[], right: readonly Vec3[]): Vec3[] {
    const down = [...left].reverse();
    return [...right, ...wheel(right.at(-1)!, down[0]!), ...down, ...wheel(down.at(-1)!, right[0]!), right[0]!];
}

/** Points of the half circle from `a` to `b`, turning left (seen from above), without `a` and `b`. */
function wheel(a: Vec3, b: Vec3): Vec3[] {
    const center = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const [rx, rz] = [a.x - center.x, a.z - center.z];
    return Array.from({ length: WHEEL_POINTS }, (_, i) => {
        const angle = (Math.PI * (i + 1)) / (WHEEL_POINTS + 1);
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        return {
            x: center.x + rx * cos + rz * sin,
            y: a.y + ((b.y - a.y) * (i + 1)) / (WHEEL_POINTS + 1),
            z: center.z + rz * cos - rx * sin,
        };
    });
}

function toPath(points: readonly Vec3[]): { path: Float32Array; distances: Float32Array } {
    const distances = new Float32Array(points.length);
    for (let i = 1; i < points.length; i++) distances[i] = distances[i - 1]! + distance3(points[i - 1]!, points[i]!);
    return { path: Float32Array.from(points.flatMap((p) => [p.x, p.y, p.z])), distances };
}

/** Adds the box around the paths; none if they lie outside the terrain. */
function withBox(model: TerrainModel, vehicles: Omit<LiftVehicles, 'min' | 'max'>): LiftVehicles[] {
    const min = { x: Infinity, y: Infinity, z: Infinity };
    const max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const path of vehicles.paths) {
        for (let i = 0; i < path.length; i += 3) {
            const p = { x: path[i]!, y: path[i + 1]!, z: path[i + 2]! };
            for (const axis of ['x', 'y', 'z'] as const) {
                min[axis] = Math.min(min[axis], p[axis]);
                max[axis] = Math.max(max[axis], p[axis]);
            }
        }
    }
    const { bounds } = model;
    for (const axis of ['x', 'z'] as const) {
        min[axis] = Math.max(min[axis], bounds.min[axis]);
        max[axis] = Math.min(max[axis], bounds.max[axis]);
    }
    if (min.x > max.x || min.z > max.z) return [];
    return [{ ...vehicles, min: { ...min, y: min.y - MAX_HANG_M }, max }];
}

/** A low-poly chair or cabin under its hanger; the size follows from the persons it holds. */
function vehicleMesh(kind: VehicleKind, occupancy: number, { chairColor, cabinColor, color }: LiftStyle): SolidMesh {
    const solid = new SolidBuilder();
    /** Box from `x0` to `x1` along the way of travel, `width` across it. */
    const box = (x0: number, x1: number, width: number, bottom: number, top: number, paint: HexColor): void =>
        solid.addBox({ x: (x0 + x1) / 2, z: 0 }, { x: 1, z: 0 }, x1 - x0, width, bottom, top, paint);
    if (kind === 'chair') {
        const width = clamp(occupancy * 0.5 + 0.2, 0.8, 4.2);
        box(-0.1, 0.1, 0.16, -2.2, 0, color);
        // the frame over the seat, the backrest behind it and the seat
        box(-0.35, -0.15, width, -2.3, -2.1, color);
        box(-0.45, -0.25, width, -3.4, -2.3, chairColor);
        box(-0.45, 0.45, width, -3.6, -3.4, chairColor);
        return solid.build();
    }
    const [length, width, height] =
        kind === 'gondola' ? [clamp(1.2 + occupancy * 0.12, 1.4, 3.6), clamp(1.1 + occupancy * 0.09, 1.3, 2.6), 2.2] : [5, 2.8, 2.7];
    const roof = kind === 'gondola' ? -1.4 : -2.2;
    const floor = roof - height;
    const [sill, lintel] = [floor + height * 0.4, roof - height * 0.15];
    box(-0.12, 0.12, 0.2, roof, 0, color);
    // body, dark window band and roof
    box(-length / 2, length / 2, width, floor, sill, cabinColor);
    box(-length / 2 + 0.05, length / 2 - 0.05, width - 0.1, sill, lintel, color);
    box(-length / 2, length / 2, width, lintel, roof, cabinColor);
    return solid.build();
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);
const distance3 = (a: Vec3, b: Vec3): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const length = (points: readonly Vec3[]): number => points.reduce((sum, p, i) => (i === 0 ? 0 : sum + distance3(points[i - 1]!, p)), 0);
