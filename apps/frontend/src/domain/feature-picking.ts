import type { FeatureTarget } from './feature-info';
import type { Point2 } from './feature-layers';
import type { Vec3 } from './geo';

/** A point of the local frame on the screen (CSS pixels) with its distance from the camera. */
export interface ScreenPoint {
    x: number;
    y: number;
    depth: number;
}

/** The ray under the pointer: its screen position and, if it hits the terrain, the ground point and its distance. */
export interface PickRay {
    x: number;
    y: number;
    ground?: Vec3;
    groundDepth?: number;
}

export interface Pick {
    target: FeatureTarget;
    /** Where the pointer meets the target, in the local frame (foot of the flag). */
    point: Vec3;
}

/** A line point may lie this much farther than the terrain under the pointer and still count as visible. */
const DEPTH_TOLERANCE_FACTOR = 1.03;
const DEPTH_TOLERANCE_M = 30;

/**
 * The target under the pointer (FR-FEAT-008): the nearest line on the screen within `tolerancePx` that is not hidden
 * behind the terrain under the pointer, lifts before runs; else a run area containing the ground point.
 * `toScreen` returns undefined for points behind the camera.
 */
export function pickTarget(
    targets: readonly FeatureTarget[],
    toScreen: (p: Vec3) => ScreenPoint | undefined,
    ray: PickRay,
    tolerancePx: number
): Pick | undefined {
    const maxDepth = ray.groundDepth !== undefined ? ray.groundDepth * DEPTH_TOLERANCE_FACTOR + DEPTH_TOLERANCE_M : Infinity;
    for (const kind of ['lift', 'run'] as const) {
        let best: (Pick & { distance: number }) | undefined;
        for (const target of targets) {
            if (target.info.kind !== kind) continue;
            for (const line of target.lines) {
                let previous = toScreen(line[0]!);
                for (let i = 1; i < line.length; i++) {
                    const current = toScreen(line[i]!);
                    if (previous && current) {
                        const t = segmentParameter(ray, previous, current);
                        const sx = previous.x + t * (current.x - previous.x);
                        const sy = previous.y + t * (current.y - previous.y);
                        const distance = Math.hypot(ray.x - sx, ray.y - sy);
                        const depth = previous.depth + t * (current.depth - previous.depth);
                        if (distance <= tolerancePx && depth <= maxDepth && (!best || distance < best.distance)) {
                            const a = line[i - 1]!;
                            const b = line[i]!;
                            const point = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) };
                            best = { target, point, distance };
                        }
                    }
                    previous = current;
                }
            }
        }
        if (best) return { target: best.target, point: best.point };
    }
    const ground = ray.ground;
    if (!ground) return undefined;
    const area = targets.find((target) => target.areas.some((ring) => containsPoint(ring, ground)));
    return area ? { target: area, point: ground } : undefined;
}

function segmentParameter(p: { x: number; y: number }, a: ScreenPoint, b: ScreenPoint): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    return lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq)) : 0;
}

/** Even-odd rule on the x/z plane. */
export function containsPoint(ring: readonly Point2[], p: { x: number; z: number }): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i]!;
        const b = ring[j]!;
        if (a.z > p.z !== b.z > p.z && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside;
}
