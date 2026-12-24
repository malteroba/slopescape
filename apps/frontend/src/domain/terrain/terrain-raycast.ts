import type { Vec3 } from '@/domain/shared/geo';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** Steps per grid cell when marching along the ray; finer than a cell so thin ridges are not skipped. */
const STEPS_PER_CELL = 2;
const BISECTION_STEPS = 20;

/**
 * First point where the ray from `origin` along `direction` hits the terrain surface,
 * or `undefined` if it misses the terrain (e.g. points at the sky or past the edge).
 */
export function intersectTerrain(model: TerrainModel, origin: Vec3, direction: Vec3): Vec3 | undefined {
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (length === 0) return undefined;
    const dir = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
    const { min, max } = model.bounds;
    const range = clipToBox(origin, dir, min, max);
    if (!range) return undefined;

    const at = (t: number): Vec3 => ({ x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t });
    const above = (t: number): number => {
        const p = at(t);
        return p.y - terrainHeightAt(model, p.x, p.z);
    };

    const cell = Math.min((max.x - min.x) / Math.max(model.width - 1, 1), (max.z - min.z) / Math.max(model.height - 1, 1));
    const step = Math.max(cell / STEPS_PER_CELL, 1e-3);
    const end = range[1];
    let previous = range[0];
    if (above(previous) <= 0) return at(previous);
    for (let t = Math.min(previous + step, end); ; t = Math.min(t + step, end)) {
        if (above(t) <= 0) {
            let low = previous;
            let high = t;
            for (let i = 0; i < BISECTION_STEPS; i++) {
                const mid = (low + high) / 2;
                if (above(mid) > 0) low = mid;
                else high = mid;
            }
            return at(high);
        }
        if (t >= end) return undefined;
        previous = t;
    }
}

/** Ray parameters `[enter, exit]` (≥ 0) inside the axis-aligned box, or `undefined` if the ray misses it. */
function clipToBox(origin: Vec3, dir: Vec3, min: Vec3, max: Vec3): [number, number] | undefined {
    let enter = 0;
    let exit = Infinity;
    for (const axis of ['x', 'y', 'z'] as const) {
        if (dir[axis] === 0) {
            if (origin[axis] < min[axis] || origin[axis] > max[axis]) return undefined;
            continue;
        }
        const t1 = (min[axis] - origin[axis]) / dir[axis];
        const t2 = (max[axis] - origin[axis]) / dir[axis];
        enter = Math.max(enter, Math.min(t1, t2));
        exit = Math.min(exit, Math.max(t1, t2));
    }
    return enter <= exit ? [enter, exit] : undefined;
}
