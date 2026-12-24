import type { Vec3 } from '@/domain/shared/geo';
import type { ViewBounds } from './view-state';

/**
 * Near plane as a fraction of the camera's height above the ground. Nothing visible is much closer than the ground
 * below: steep slopes beside the camera come to about a third of the height, trees and cables stay below the
 * camera's minimum clearance.
 */
export const NEAR_PER_HEIGHT = 0.1;
export const MIN_NEAR_M = 1;
/** The far plane lies this much beyond the farthest corner of the terrain, so the terrain is never cut off. */
const FAR_MARGIN = 1.05;

export interface DepthRange {
    near: number;
    far: number;
}

/**
 * Near and far plane for a camera over the terrain. The depth buffer resolves `far / near` steps unevenly, finest
 * near the camera; a fixed near plane of 1 m over a 100 km far plane leaves too little precision far away, so
 * surfaces lying on each other (terrain, pistes, forest) flicker, above all on phones. Keeping near as large and
 * far as small as the view allows avoids that.
 */
export function depthRange(camera: Vec3, groundY: number, bounds: ViewBounds): DepthRange {
    const near = Math.max(MIN_NEAR_M, (camera.y - groundY) * NEAR_PER_HEIGHT);
    let farthest = 0;
    for (const x of [bounds.min.x, bounds.max.x]) {
        for (const y of [bounds.min.y, bounds.max.y]) {
            for (const z of [bounds.min.z, bounds.max.z])
                farthest = Math.max(farthest, Math.hypot(x - camera.x, y - camera.y, z - camera.z));
        }
    }
    return { near, far: Math.max(farthest * FAR_MARGIN, near * 2) };
}
