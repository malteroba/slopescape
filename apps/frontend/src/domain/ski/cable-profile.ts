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

/** Nodes of an aerial lift cable: the given ones and the pylons added between them, with the absolute height of the cable at each. */
export interface CableProfile {
    points: Point2[];
    tops: number[];
}

/** Added pylons keep at least this distance to the nodes next to them, in metres. */
const MIN_ADDED_SPAN_M = 40;
/** Upper bound of raising rounds; every round raises at least one pylon, which is capped. */
const MAX_ROUNDS = 100;
const EPSILON = 1e-3;

/**
 * Course of an aerial lift cable spanned straight between its nodes (FR-FEAT-002). OSM has no pylon heights, so they are
 * derived (see `raisePylons`). Where the cable still comes too close to the ground, OSM lacks pylons (often all of them):
 * one is added at the worst place of the line until every span is clear or too short for another.
 */
export function cableProfile(given: readonly Point2[], groundY: (p: Point2) => number, options: CableProfileOptions): CableProfile {
    const points = [...given];
    for (;;) {
        const tops = raisePylons(points, groundY, options);
        let worst: (Deficit & { span: number }) | undefined;
        for (let i = 0; i < points.length - 1; i++) {
            const [a, b] = [points[i]!, points[i + 1]!];
            const deficit = worstDeficit(a, b, tops[i]!, tops[i + 1]!, groundY, options, MIN_ADDED_SPAN_M);
            if (deficit && (!worst || deficit.need > worst.need)) worst = { ...deficit, span: i };
        }
        if (!worst) return { points, tops };
        points.splice(worst.span + 1, 0, between(points[worst.span]!, points[worst.span + 1]!, worst.t));
    }
}

/**
 * Absolute height of the cable at every node: the stations get `stationHeight`, every inner node a pylon starting at
 * `minPylonHeight`. Pylons are raised until the straight cable keeps `clearance` above the ground along every span, but
 * never above `maxPylonHeight`.
 */
function raisePylons(points: readonly Point2[], groundY: (p: Point2) => number, options: CableProfileOptions): number[] {
    const { stationHeight } = options;
    const minHeight = options.minPylonHeight;
    const maxHeight = Math.max(options.maxPylonHeight, minHeight);
    const last = points.length - 1;
    const ground = points.map(groundY);
    const heights = points.map((_, i) => (i === 0 || i === last ? stationHeight : minHeight));
    const isPylon = (i: number): boolean => i > 0 && i < last && heights[i]! < maxHeight - EPSILON;
    const raise = (i: number, by: number): boolean => {
        const before = heights[i]!;
        heights[i] = Math.min(before + by, maxHeight);
        return heights[i] - before > EPSILON;
    };

    for (let round = 0; round < MAX_ROUNDS; round++) {
        let raised = false;
        for (let i = 0; i < last; i++) {
            const deficit = worstDeficit(
                points[i]!,
                points[i + 1]!,
                ground[i]! + heights[i]!,
                ground[i + 1]! + heights[i + 1]!,
                groundY,
                options
            );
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
}

interface Deficit {
    /** What the cable lacks to the clearance, in metres. */
    need: number;
    /** Where, as a share of the span. */
    t: number;
}

/** The place of a span where the cable lacks the most, looked for at least `margin` metres away from both ends. */
function worstDeficit(
    a: Point2,
    b: Point2,
    ya: number,
    yb: number,
    groundY: (p: Point2) => number,
    { clearance, spacing }: CableProfileOptions,
    margin = 0
): Deficit | undefined {
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(length / spacing);
    let worst: Deficit | undefined;
    for (let s = 1; s < steps; s++) {
        const t = s / steps;
        if (Math.min(t, 1 - t) * length < margin) continue;
        const need = groundY(between(a, b, t)) + clearance - (ya + (yb - ya) * t);
        if (need > EPSILON && (!worst || need > worst.need)) worst = { need, t };
    }
    return worst;
}

function between(a: Point2, b: Point2, t: number): Point2 {
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}
