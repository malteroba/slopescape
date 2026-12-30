import { type FeatureLayer, SegmentBuilder } from '@/domain/geometry/line-segments';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { clipPolyline, clipToBounds, dashes, densify, lerp3, project } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import { type SkiFeature, type SkiLift, hasShortSpans, isAerialLift, isUndergroundLift } from '@/domain/map-data/ski-feature';
import type { Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import { DEFAULT_RENDERING_STYLE, type LiftStyle } from '@/domain/style/rendering-style';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { type CableProfile, cableProfile } from './cable-profile';
import { type LiftVehicles, buildLiftVehicles } from './lift-vehicles';

/** Pylons reach this far below the ground so that they do not float on slopes. */
const PYLON_FOUNDATION_M = 1;
/** Crossbars are this much longer than the distance between the two cables. */
const CROSSBAR_OVERHANG = 1.1;

/** Lift lines, and the pylons (an object each), chairs and cabins of aerial lifts. */
export interface LiftGeometry {
    lines: FeatureLayer;
    pylons: SolidMesh;
    vehicles: LiftVehicles[];
}

/**
 * Turns lifts into geometry on the terrain (FR-FEAT-002): surface lifts follow the surface, dashed where they run through
 * a tunnel (map convention, like runs), aerial lifts span
 * two parallel straight cables, one per direction of travel, between their nodes. Every inner node of an aerial lift
 * is taken as a pylon, a mast with a crossbar carrying both cables; its height, and further pylons where OSM lacks them,
 * follow from `cableProfile`. Parts outside the terrain are cut off. Runs are built separately (see `buildPistes`).
 */
export function buildLifts(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: LiftStyle = DEFAULT_RENDERING_STYLE.lifts
): LiftGeometry {
    const { color, surfaceOffset } = style;
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const lifts = new SegmentBuilder(style.lineWidth);
    const pylons = new SolidBuilder();
    const vehicles: LiftVehicles[] = [];

    for (const lift of features.filter((feature): feature is SkiLift => feature.kind === 'lift')) {
        const aerial = isAerialLift(lift);
        for (const line of lift.lines) {
            const points = project(line, projection);
            if (aerial) {
                const cables = addCable(lifts, pylons, lift, points, model, style);
                if (cables) vehicles.push(...buildLiftVehicles(lift, cables, model, style));
                continue;
            }
            for (const piece of clipToBounds(points, model.bounds)) {
                for (const part of isUndergroundLift(lift) ? dashes(piece, style.tunnelDashM) : [piece]) {
                    lifts.addPolyline(
                        densify(part, spacing).map((p) => ({ x: p.x, y: groundY(p) + surfaceOffset, z: p.z })),
                        color
                    );
                }
            }
        }
    }
    return { lines: lifts.build(), pylons: pylons.build(), vehicles };
}

/**
 * The cable is profiled on the whole line, so that cutting the terrain does not change the pylons inside. Returns both
 * cables, not cut to the terrain.
 */
function addCable(
    lines: SegmentBuilder,
    pylons: SolidBuilder,
    lift: SkiLift,
    line: Point2[],
    model: TerrainModel,
    style: LiftStyle
): [Vec3[], Vec3[]] | undefined {
    if (line.length < 2) return undefined;
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const { points, tops } = liftCableProfile(lift, line, model, style);
    const last = points.length - 1;
    const directions = cableDirections(points);
    for (const piece of cableLines(points, tops, style.cableSpacing, model)) lines.addPolyline(piece, style.color);

    const { min, max } = model.bounds;
    for (let i = 1; i < last; i++) {
        const p = points[i]!;
        if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
        const along = directions[i]!;
        const top = tops[i]!;
        const width = style.pylonWidth;
        pylons.startObject();
        pylons.addBox(p, along, width, width, groundY(p) - PYLON_FOUNDATION_M, top, style.color);
        pylons.addBox(p, along, width, style.cableSpacing * CROSSBAR_OVERHANG, top - width, top, style.color);
    }
    return wholeCables(points, tops, style.cableSpacing);
}

/** Nodes and heights of the cable of an aerial lift along one of its lines, as drawn and highlighted. */
export function liftCableProfile(lift: SkiLift, line: readonly Point2[], model: TerrainModel, style: LiftStyle): CableProfile {
    return cableProfile(line, (p) => terrainHeightAt(model, p.x, p.z), {
        stationHeight: style.cableHeight,
        minPylonHeight: style.pylonMinHeight,
        maxPylonHeight: style.pylonMaxHeight,
        clearance: style.cableClearance,
        spacing: sampleSpacing(model),
        fillLongSpans: hasShortSpans(lift),
        ...(lift.tunnel && { tunnel: true }),
    });
}

/**
 * Outlines of the pylons of an aerial lift (as built by `buildLifts`): the mast from the ground to the cables and the
 * crossbar under them, as lines in the local frame; pylons outside the terrain are left out.
 */
export function pylonLines(points: readonly Point2[], tops: readonly number[], spacing: number, model: TerrainModel): Vec3[][] {
    const directions = cableDirections(points);
    const { min, max } = model.bounds;
    const lines: Vec3[][] = [];
    for (let i = 1; i < points.length - 1; i++) {
        const p = points[i]!;
        if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
        const top = tops[i]!;
        const half = (spacing * CROSSBAR_OVERHANG) / 2;
        const across = { x: -directions[i]!.z, z: directions[i]!.x };
        lines.push([
            { x: p.x, y: terrainHeightAt(model, p.x, p.z), z: p.z },
            { x: p.x, y: top, z: p.z },
        ]);
        lines.push([
            { x: p.x - across.x * half, y: top, z: p.z - across.z * half },
            { x: p.x + across.x * half, y: top, z: p.z + across.z * half },
        ]);
    }
    return lines;
}

/** Direction of an aerial lift at every node: halfway between the spans before and after it. */
function cableDirections(points: readonly Point2[]): Point2[] {
    const last = points.length - 1;
    return points.map((p, i) =>
        i === 0 ? bisector(p, p, points[1]!) : i === last ? bisector(points[i - 1]!, p, p) : bisector(points[i - 1]!, p, points[i + 1]!)
    );
}

/**
 * The two cables of an aerial lift, one per direction of travel, half `spacing` to either side of the line at the
 * heights `tops` (see `cableProfile`); clipped to the terrain.
 */
export function cableLines(points: readonly Point2[], tops: readonly number[], spacing: number, model: TerrainModel): Vec3[][] {
    return wholeCables(points, tops, spacing).flatMap((cable) => clipPolyline(cable, model.bounds, lerp3));
}

/** The left-hand and the right-hand cable, seen along the line, inside and outside the terrain. */
function wholeCables(points: readonly Point2[], tops: readonly number[], spacing: number): [Vec3[], Vec3[]] {
    const directions = cableDirections(points);
    const cable = (offset: number): Vec3[] =>
        points.map((p, i) => ({ x: p.x - directions[i]!.z * offset, y: tops[i]!, z: p.z + directions[i]!.x * offset }));
    return [cable(-spacing / 2), cable(spacing / 2)];
}

/** Unit vector halfway between the directions of the spans before and after `p`. */
function bisector(before: Point2, p: Point2, after: Point2): Point2 {
    const unit = (a: Point2, b: Point2): Point2 => {
        const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
    };
    const [u, v] = [unit(before, p), unit(p, after)];
    const sum = { x: u.x + v.x, z: u.z + v.z };
    const length = Math.hypot(sum.x, sum.z);
    return length > 1e-9 ? { x: sum.x / length, z: sum.z / length } : u;
}
