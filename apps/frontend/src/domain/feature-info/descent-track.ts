import type { Vec3 } from '@/domain/shared/geo';

/** A picked point this close to the track (horizontally) lies on it; farther ones are on another branch of the run. */
const ON_TRACK_M = 5;

/** A place on the longest descent of a run, with its distance from the top along the slope, as in the elevation profile. */
export interface TrackPoint {
    /** In the local frame, where the flag stands. */
    position: Vec3;
    distanceM: number;
}

/** The place at a distance along the track, linear between its points; beyond the ends the end. */
export function positionOnTrack(track: readonly TrackPoint[], distanceM: number): Vec3 {
    const next = track.findIndex((point) => point.distanceM >= distanceM);
    if (next < 0) return track.at(-1)!.position;
    if (next === 0) return track[0]!.position;
    const a = track[next - 1]!;
    const b = track[next]!;
    return between(a.position, b.position, (distanceM - a.distanceM) / (b.distanceM - a.distanceM));
}

/** The distance of the place on the track nearest to `point`; undefined if the point is not on it. */
export function distanceOnTrack(track: readonly TrackPoint[], point: Vec3): number | undefined {
    let best: { offM: number; distanceM: number } | undefined;
    for (let i = 1; i < track.length; i++) {
        const a = track[i - 1]!;
        const b = track[i]!;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const lengthSq = dx * dx + dz * dz;
        const along = (point.x - a.position.x) * dx + (point.z - a.position.z) * dz;
        const t = lengthSq > 0 ? Math.max(0, Math.min(1, along / lengthSq)) : 0;
        const offM = Math.hypot(point.x - (a.position.x + t * dx), point.z - (a.position.z + t * dz));
        if (offM <= ON_TRACK_M && (!best || offM < best.offM)) {
            best = { offM, distanceM: a.distanceM + t * (b.distanceM - a.distanceM) };
        }
    }
    return best?.distanceM;
}

const between = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) });
