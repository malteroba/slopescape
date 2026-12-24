import type { Vec3 } from '@/domain/shared/geo';

/** A horizontal shift in metres, or a horizontal velocity in metres per second. */
export interface GroundShift {
    x: number;
    z: number;
}

/** Total horizontal shift of the view since the start of a drag, at the time of a pointer move. */
export interface PanSample {
    timeMs: number;
    x: number;
    z: number;
}

/** The glide after a release slows down to 1/e within this time; it travels release speed × this time in all. */
export const GLIDE_TIME_S = 0.2;
/** The release speed is measured over the moves of this last time span. */
const VELOCITY_WINDOW_MS = 100;
/** No glide if the pointer rested this long before the release. */
const REST_BEFORE_RELEASE_MS = 50;
/** The glide ends below this speed, per metre of camera distance (then less than 0.3 % of it is left to travel). */
const GLIDE_STOP_PER_DISTANCE = 0.01;

/**
 * Grab panning (FR-CAM-003): the horizontal shift of camera and target that puts the grabbed terrain point back on
 * the ray from the camera through the pointer. The ray is cut with the horizontal plane through the grabbed point,
 * so the point stays exactly under the pointer while the view moves on the ground plane. Undefined when the ray
 * does not meet that plane, or only farther than `reachM` (near the horizon, where a pixel spans kilometres).
 */
export function grabPanShift(grab: Vec3, origin: Vec3, direction: Vec3, reachM: number): GroundShift | undefined {
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (length === 0 || direction.y === 0) return undefined;
    const t = (grab.y - origin.y) / direction.y;
    if (t <= 0 || t * length > reachM) return undefined;
    return { x: grab.x - (origin.x + t * direction.x), z: grab.z - (origin.z + t * direction.z) };
}

/** Speed of the drag at its release, from the moves of the last `VELOCITY_WINDOW_MS`; zero if the pointer rested. */
export function releaseVelocity(samples: readonly PanSample[], releaseMs: number): GroundShift {
    const last = samples.at(-1);
    if (!last || releaseMs - last.timeMs > REST_BEFORE_RELEASE_MS) return { x: 0, z: 0 };
    const index = samples.findIndex((sample) => sample.timeMs >= last.timeMs - VELOCITY_WINDOW_MS);
    // with a single move in the window, the span starts at the move before it
    const start = samples[index === samples.length - 1 ? Math.max(index - 1, 0) : index]!;
    const seconds = (last.timeMs - start.timeMs) / 1000;
    if (seconds <= 0) return { x: 0, z: 0 };
    return { x: (last.x - start.x) / seconds, z: (last.z - start.z) / seconds };
}

/** One step of the glide: exponential slowdown, exact for any step length. */
export function glide(velocity: GroundShift, seconds: number): { shift: GroundShift; velocity: GroundShift } {
    const decay = Math.exp(-seconds / GLIDE_TIME_S);
    const travel = GLIDE_TIME_S * (1 - decay);
    return {
        shift: { x: velocity.x * travel, z: velocity.z * travel },
        velocity: { x: velocity.x * decay, z: velocity.z * decay },
    };
}

export function isGlideOver(velocity: GroundShift, cameraDistanceM: number): boolean {
    return Math.hypot(velocity.x, velocity.z) < GLIDE_STOP_PER_DISTANCE * cameraDistanceM;
}
