import type { Vec3 } from '@/domain/shared/geo';
import { type GroundShift, grabPanShift } from './grab-pan';

/** The part of the canvas that nothing covers, in client pixels. */
export interface VisibleArea {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** The way that is left shrinks to 1/e within this time. */
const APPROACH_TIME_S = 0.15;
/** Where the centre of the area looks at the sky or far away (a flat view), lower places are tried in this many steps. */
const STEPS_DOWN = 8;

/**
 * The horizontal shift of the view that puts `point` in the centre of the visible area, `belowPx` lower (a flag stands above
 * its foot). `rayThrough`: the ray through a place on the screen; it meets the height of the point at most `reachM` away,
 * else the next lower place is taken. Undefined if none is.
 */
export function centreShift(
    point: Vec3,
    area: VisibleArea,
    belowPx: number,
    reachM: number,
    rayThrough: (x: number, y: number) => { origin: Vec3; direction: Vec3 }
): GroundShift | undefined {
    const x = (area.left + area.right) / 2;
    const y = Math.min((area.top + area.bottom) / 2 + belowPx, area.bottom);
    for (let step = 0; step <= STEPS_DOWN; step++) {
        const { origin, direction } = rayThrough(x, y + ((area.bottom - y) * step) / STEPS_DOWN);
        const shift = grabPanShift(point, origin, direction, reachM);
        if (shift) return shift;
    }
    return undefined;
}

/** The part of a shift to take in one frame: fast at first, then slowing down; exact for any step length. */
export function approach(shift: GroundShift, seconds: number): GroundShift {
    const share = 1 - Math.exp(-seconds / APPROACH_TIME_S);
    return { x: shift.x * share, z: shift.z * share };
}
