import type { Point2 } from '@/domain/shared/point';

export interface CableProfileOptions {
    /** Height of the cable above the ground at the first and last node (the stations), in metres. */
    stationHeight: number;
    /** Height range of the pylons at the inner nodes, in metres. */
    minPylonHeight: number;
    maxPylonHeight: number;
    /** Minimum distance between the cable and the ground along every span, in metres. */
    clearance: number;
    /** Distance between the points at which the clearance is checked. */
    spacing: number;
}

/** Upper bound of raising rounds; every round raises at least one pylon, which is capped. */
const MAX_ROUNDS = 100;
const EPSILON = 1e-3;

/**
 * Heights of an aerial lift cable spanned straight between its nodes (FR-FEAT-002). OSM has no pylon heights, so
 * they are derived: the stations get `stationHeight`, every inner node a pylon starting at `minPylonHeight`. Pylons are
 * raised until the straight cable keeps `clearance` above the ground along every span, but never above
 * `maxPylonHeight`. Returns the absolute height of the cable at every node.
 */
export function cableProfile(points: readonly Point2[], groundY: (p: Point2) => number, options: CableProfileOptions): number[] {
    const { stationHeight, clearance, spacing } = options;
    const minHeight = options.minPylonHeight;
    const maxHeight = Math.max(options.maxPylonHeight, minHeight);
    const last = points.length - 1;
    const ground = points.map(groundY);
    const heights = points.map((_, i) => (i === 0 || i === last ? stationHeight : minHeight));
    const isPylon = (i: number): boolean => i > 0 && i < last && heights[i]! < maxHeight - EPSILON;
    const raise = (i: number, by: number): boolean => {
        const before = heights[i]!;
        heights[i] = Math.min(before + by, maxHeight);
        return heights[i]! - before > EPSILON;
    };

    for (let round = 0; round < MAX_ROUNDS; round++) {
        let raised = false;
        for (let i = 0; i < last; i++) {
            const deficit = worstDeficit(points[i]!, points[i + 1]!, ground[i]! + heights[i]!, ground[i + 1]! + heights[i + 1]!);
            if (!deficit) continue;
            const { need, t } = deficit;
            const [canA, canB] = [isPylon(i), isPylon(i + 1)];
            // lifting both ends by `need` lifts the whole span by it; a single end has to make up for the other
            if (canA && canB) raised = [raise(i, need), raise(i + 1, need)].includes(true) || raised;
            else if (canA) raised = raise(i, need / (1 - t)) || raised;
            else if (canB) raised = raise(i + 1, need / t) || raised;
        }
        if (!raised) break;
    }
    return ground.map((y, i) => y + heights[i]!);

    function worstDeficit(a: Point2, b: Point2, ya: number, yb: number): { need: number; t: number } | undefined {
        const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / spacing);
        let worst: { need: number; t: number } | undefined;
        for (let s = 1; s < steps; s++) {
            const t = s / steps;
            const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
            const need = groundY(p) + clearance - (ya + (yb - ya) * t);
            if (need > EPSILON && (!worst || need > worst.need)) worst = { need, t };
        }
        return worst;
    }
}
