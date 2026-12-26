import type { UnitSystem } from '@/domain/shared/units';

/** Enough for a chart as wide as the details panel; the profiles of all runs travel from the worker with their targets. */
const MAX_POINTS = 100;
/** The gradient at a place is the mean over this length around it, as for the steepest part in the facts of a run. */
const GRADIENT_WINDOW_M = 30;

/** The heights along one way down a run (`longestDescents`), from its top (FR-FEAT-021). */
export interface ElevationProfile {
    /** At least two; distances ascend from 0 and are measured along the slope, like the length of the run. */
    points: readonly ElevationProfilePoint[];
    /** Units to label it in. */
    units: UnitSystem;
}

export interface ElevationProfilePoint {
    distanceM: number;
    elevationM: number;
}

/** The profile along `path`, thinned out to evenly spaced points where it has more than `MAX_POINTS`. */
export function elevationProfile(path: readonly ProfilePoint[], units: UnitSystem): ElevationProfile | undefined {
    const distances = distancesAlong(path);
    const points = path.map((p, i) => ({ distanceM: distances[i]!, elevationM: p.h }));
    const distanceM = distances.at(-1) ?? 0;
    if (points.length < 2 || distanceM <= 0) return undefined;
    if (points.length <= MAX_POINTS) return { points, units };
    const thinned = Array.from({ length: MAX_POINTS }, (_, i) => {
        const at = (distanceM * i) / (MAX_POINTS - 1);
        return { distanceM: at, elevationM: elevationAt(points, at) };
    });
    return { points: thinned, units };
}

/** The distance of every point from the first, along the slope. */
export function distancesAlong(path: readonly ProfilePoint[]): number[] {
    let distanceM = 0;
    return path.map((p, i) => {
        const q = path[i - 1];
        if (q) distanceM += Math.hypot(p.x - q.x, p.z - q.z, p.h - q.h);
        return distanceM;
    });
}

/** The height at a distance along the profile, linear between its points; beyond the ends the height of the end. */
export function elevationAt(points: readonly ElevationProfilePoint[], distanceM: number): number {
    const next = points.findIndex((point) => point.distanceM >= distanceM);
    if (next < 0) return points.at(-1)!.elevationM;
    if (next === 0) return points[0]!.elevationM;
    const a = points[next - 1]!;
    const b = points[next]!;
    return a.elevationM + ((distanceM - a.distanceM) / (b.distanceM - a.distanceM)) * (b.elevationM - a.elevationM);
}

/** The gradient (rise over horizontal run) around a distance along the profile: positive downhill, negative uphill. */
export function gradientAt(points: readonly ElevationProfilePoint[], distanceM: number): number {
    const lengthM = points.at(-1)!.distanceM;
    const windowM = Math.min(GRADIENT_WINDOW_M, lengthM);
    // at the ends the window lies inside the profile
    const from = Math.max(0, Math.min(lengthM - windowM, distanceM - windowM / 2));
    const dropM = elevationAt(points, from) - elevationAt(points, from + windowM);
    // distances are along the slope
    const horizontalM = Math.sqrt(Math.max(0, windowM ** 2 - dropM ** 2));
    return horizontalM > 0 ? dropM / horizontalM : 0;
}

/** A point of a run with its true elevation (not exaggerated) in metres. */
export interface ProfilePoint {
    x: number;
    z: number;
    h: number;
}
