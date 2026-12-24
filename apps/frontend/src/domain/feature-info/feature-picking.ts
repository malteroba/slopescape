import type { Vec3 } from '@/domain/shared/geo';
import { FEATURE_KINDS, type FeatureTarget, type PickArea } from './feature-info';

/** A point of the local frame on the screen (CSS pixels) with its distance from the camera. */
export interface ScreenPoint {
    x: number;
    y: number;
    depth: number;
    /** Screen pixels per metre at this point (across the view direction). */
    pxPerM: number;
}

/** The ray under the pointer: its screen position and, if it hits the terrain, the distance of the ground point. */
export interface PickRay {
    x: number;
    y: number;
    groundDepth?: number;
}

export interface Pick {
    target: FeatureTarget;
    /** Where the pointer meets the target, in the local frame (foot of the flag). */
    point: Vec3;
    /** Hit on one of its pins or areas: the flag stands on a fixed spot (`point`), not where the pointer is. */
    onPin?: boolean;
    /** The pin's title, if it has one (e.g. a lift's top station). */
    title?: string;
}

/** Radius of a pin on the screen at full size, in CSS pixels (`.pin` in `styles/labels.css`). */
export const PIN_RADIUS_PX = 12;

/** A line point may lie this much farther than the terrain under the pointer and still count as visible. */
const DEPTH_TOLERANCE_FACTOR = 1.03;
const DEPTH_TOLERANCE_M = 30;

/**
 * The target under the pointer (FR-FEAT-008): the nearest pick line on the screen within `tolerancePx` (plus the
 * target's band), or a pick area the pointer lies in, that is not hidden behind the terrain under the pointer;
 * a pin of any kind first, then restaurants before lifts before runs.
 * `toScreen` returns undefined for points behind the camera; `pinShiftPx` is how far a pin is drawn to the side of its point
 * (pins at the same point fanned out, `HtmlLabelView`).
 */
export function pickTarget(
    targets: readonly FeatureTarget[],
    toScreen: (p: Vec3) => ScreenPoint | undefined,
    ray: PickRay,
    tolerancePx: number,
    pinShiftPx: (targetId: string, position: Vec3) => number = () => 0
): Pick | undefined {
    const maxDepth = ray.groundDepth !== undefined ? ray.groundDepth * DEPTH_TOLERANCE_FACTOR + DEPTH_TOLERANCE_M : Infinity;
    // a pin before anything else, of any kind: the nearest pin under the pointer (pins on one building are fanned out,
    // so a lift station's pin beside a restaurant's is hit although it lies in the restaurant's house)
    let pinned: (Pick & { distance: number }) | undefined;
    for (const target of targets) {
        for (const pin of target.pickPins ?? []) {
            const screen = toScreen(pin.position);
            if (!screen || screen.depth > maxDepth) continue;
            const x = screen.x + pinShiftPx(target.id, pin.position);
            const distance = Math.hypot(ray.x - x, ray.y - screen.y) - (tolerancePx + PIN_RADIUS_PX);
            if (distance <= 0 && (!pinned || distance < pinned.distance)) {
                pinned = { target, point: pin.position, distance, onPin: true, ...(pin.title !== undefined && { title: pin.title }) };
            }
        }
    }
    if (pinned) {
        const { target, point, title } = pinned;
        return { target, point, onPin: true, ...(title !== undefined && { title }) };
    }
    for (const kind of FEATURE_KINDS) {
        let best: (Pick & { distance: number }) | undefined;
        for (const target of targets) {
            if (target.info.kind !== kind) continue;
            for (const area of target.pickAreas ?? []) {
                const anchor = toScreen(area.anchor);
                if (anchor && anchor.depth <= maxDepth && (!best || best.distance > 0) && insideArea(ray, area, toScreen)) {
                    best = { target, point: area.anchor, distance: 0, onPin: true, ...(area.title !== undefined && { title: area.title }) };
                }
            }
            for (const line of target.pickLines) {
                let previous = toScreen(line[0]!);
                for (let i = 1; i < line.length; i++) {
                    const current = toScreen(line[i]!);
                    if (previous && current) {
                        const t = segmentParameter(ray, previous, current);
                        const sx = previous.x + t * (current.x - previous.x);
                        const sy = previous.y + t * (current.y - previous.y);
                        const distance = Math.hypot(ray.x - sx, ray.y - sy);
                        const depth = previous.depth + t * (current.depth - previous.depth);
                        // a band around the line: e.g. the space between the cables of an aerial lift
                        const halfWidthPx = target.pickHalfWidthM * (previous.pxPerM + t * (current.pxPerM - previous.pxPerM));
                        if (distance <= tolerancePx + halfWidthPx && depth <= maxDepth && (!best || distance < best.distance)) {
                            const a = line[i - 1]!;
                            const b = line[i]!;
                            const point = target.flagAnchor ?? {
                                x: a.x + t * (b.x - a.x),
                                y: a.y + t * (b.y - a.y),
                                z: a.z + t * (b.z - a.z),
                            };
                            best = { target, point, distance };
                        }
                    }
                    previous = current;
                }
            }
        }
        if (best) {
            const { target, point, onPin, title } = best;
            return { target, point, ...(onPin && { onPin }), ...(title !== undefined && { title }) };
        }
    }
    return undefined;
}

/** The pointer lies inside the screen hull of the area's corners (all of them in front of the camera). */
function insideArea(p: { x: number; y: number }, area: PickArea, toScreen: (p: Vec3) => ScreenPoint | undefined): boolean {
    const points: ScreenPoint[] = [];
    for (const corner of area.corners) {
        const point = toScreen(corner);
        if (!point) return false;
        points.push(point);
    }
    const hull = convexHull(points);
    if (hull.length < 3) return false;
    // the hull turns one way: the pointer lies on the inner side of every edge
    for (let i = 0; i < hull.length; i++) {
        const a = hull[i]!;
        const b = hull[(i + 1) % hull.length]!;
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0) return false;
    }
    return true;
}

/** Convex hull (monotone chain), turning with positive cross products. */
function convexHull(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
    const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    if (sorted.length < 3) return sorted;
    const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number =>
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lower: { x: number; y: number }[] = [];
    for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
        lower.push(p);
    }
    const upper: { x: number; y: number }[] = [];
    for (const p of [...sorted].reverse()) {
        while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
        upper.push(p);
    }
    return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function segmentParameter(p: { x: number; y: number }, a: ScreenPoint, b: ScreenPoint): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    return lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq)) : 0;
}
