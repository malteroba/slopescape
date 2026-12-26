import { LocalProjection } from '@/domain/geometry/local-projection';
import { distanceToSegment } from '@/domain/geometry/polygon-2d';
import { clipToBounds, densify, project, withoutRepeats } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Road } from '@/domain/map-data/road';
import { addFace, joinTunnels, lengthOf, pointKey, unit } from '@/domain/map-features/tunnel-structures';
import { hexToRgb } from '@/domain/shared/color';
import type { Vec3 } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { RoadStyle } from '@/domain/style/rendering-style';
import { type DrapedSurface, DrapedSurfaceBuilder } from '@/domain/terrain/draped-surface';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

/** The height of the terrain below a bridge is taken at points of this distance. */
const STEP_M = 5;
/** At its ends a bridge is tilted across like the road on the terrain there; it becomes level over this length. */
const LEVEL_AFTER_M = 30;
/** Limits the corner offset at sharp bends to this multiple of half the width. */
const MAX_MITER = 2;
/** Thickness of the slab below the road. */
const SLAB_M = 1.5;
/** The slab ends this far below the road, so that both do not flicker. */
const SLAB_BELOW_ROAD_M = 0.3;
const PARAPET_WIDTH_M = 0.8;
const PARAPET_HEIGHT_M = 1;
/** Piers stand about this far apart, … */
const SPAN_M = 45;
/** … only where the bridge is at least this high, … */
const PIER_MIN_HEIGHT_M = 6;
/** … and not on a road below, with this room beside it. */
const PIER_ROOM_M = 2;
const PIER_LENGTH_M = 2.5;
/** Width of a pier as a part of that of the road. */
const PIER_WIDTH_FRACTION = 0.5;
/** Piers reach this far below the ground, so that they do not float on slopes. */
const FOUNDATION_M = 4;
/** An end this close to the edge of the region was cut off there. */
const AT_EDGE_M = 0.01;

/** The way of a road over a bridge (FR-FEAT-024). */
export interface Bridge {
    /** Centre of the road with its height. */
    points: Vec3[];
    /** At each point, how much higher the road is per metre to the right. */
    tilts: number[];
    /** Width of the road in metres. */
    width: number;
}

/**
 * Finds the bridges to draw: those that rise at least `style.minBridgeHeight` above the terrain. They lead straight from
 * the terrain at one end to that at the other, over ground rising above that line; bridges mapped in several pieces count
 * as one. `roads` are the given ones, with `bridge` left only at the bridges found: the others lie on the terrain.
 */
export function layBridges(roads: readonly Road[], model: TerrainModel, style: RoadStyle): { bridges: Bridge[]; roads: Road[] } {
    const projection = new LocalProjection(model.origin);
    const onGround = new Set(roads.filter((road) => !road.bridge).flatMap((road) => road.line.map(pointKey)));
    const joined = joinTunnels(
        roads.filter((road) => road.bridge),
        onGround
    ).map(({ line, roadClass }) => ({ line, points: project(line, projection), width: style.widths[roadClass] }));
    // the longest first: ramps end on them
    joined.sort((a, b) => lengthOf(b.points) - lengthOf(a.points));

    const bridges: Bridge[] = [];
    const drawn = new Set<string>();
    for (const { line, points, width } of joined) {
        const laid = clipToBounds(points, model.bounds)
            .map((piece) => layBridge(piece, width, model, style, bridges))
            .filter((bridge) => bridge !== undefined);
        if (laid.length === 0) continue;
        bridges.push(...laid);
        for (const segment of segmentKeys(line)) drawn.add(segment);
    }
    return {
        bridges,
        roads: roads.map((road) => {
            if (!road.bridge || segmentKeys(road.line).some((segment) => drawn.has(segment))) return road;
            const onTerrain = { ...road };
            delete onTerrain.bridge;
            return onTerrain;
        }),
    };
}

/** The segments of a line, whatever its direction. */
const segmentKeys = (line: Road['line']): string[] =>
    line.slice(1).map((point, i) => [pointKey(line[i]!), pointKey(point)].sort().join(' '));

/** Undefined where the bridge hardly rises above the terrain. */
function layBridge(
    line: readonly Point2[],
    width: number,
    model: TerrainModel,
    style: RoadStyle,
    others: readonly Bridge[]
): Bridge | undefined {
    const points = withoutRepeats(densify(line, STEP_M));
    if (points.length < 2) return undefined;
    const ground = points.map(({ x, z }) => terrainHeightAt(model, x, z) + style.offset);
    const last = points.length - 1;
    const heights = [...ground];
    for (const i of [0, last]) heights[i] = heightOnBridge(points[i]!, others) ?? ground[i]!;
    // the height where the edge of the region cuts a bridge is unknown: it goes on level
    const cut = [0, last].map((i) => isAtEdge(points[i]!, model));
    if (cut[0]) heights[0] = Math.max(heights[0]!, heights[last]!);
    if (cut[1]) heights[last] = Math.max(heights[0]!, heights[last]!);

    const distances = [0];
    for (let i = 1; i <= last; i++) {
        distances.push(distances[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
    }
    if (!tautLine(distances, heights).some((y, i) => y - ground[i]! >= style.minBridgeHeight)) return undefined;

    const total = distances[last]!;
    const levelAfter = Math.min(LEVEL_AFTER_M, total / 2);
    /** Height of the terrain below the edge of the road, on the right (1) or left (-1) at point `i`. */
    const besideAt = (i: number, side: number): number => {
        const right = rightOf(points, i);
        const across = (side * width) / 2;
        return terrainHeightAt(model, points[i]!.x + right.x * across, points[i]!.z + right.z * across) + style.offset;
    };
    // only where the road goes on on the terrain
    const tiltAt = (i: number): number => (heights[i] === ground[i] ? (besideAt(i, 1) - besideAt(i, -1)) / width : 0);
    const [start, end] = [tiltAt(0), tiltAt(last)];
    const tilts = distances.map((d) => start * Math.max(1 - d / levelAfter, 0) + end * Math.max(1 - (total - d) / levelAfter, 0));
    // between the ends no terrain may cover an edge of the road either
    for (let i = 1; i < last; i++) {
        for (const side of [-1, 1]) heights[i] = Math.max(heights[i]!, besideAt(i, side) - (side * tilts[i]! * width) / 2);
    }
    const road = tautLine(distances, heights);
    return { points: points.map(({ x, z }, i) => ({ x, y: road[i]!, z })), tilts, width };
}

/** Height of the road where `p` is a point of one of the bridges. */
function heightOnBridge(p: Point2, bridges: readonly Bridge[]): number | undefined {
    for (const { points } of bridges) {
        const found = points.find(({ x, z }) => Math.hypot(x - p.x, z - p.z) < AT_EDGE_M);
        if (found) return found.y;
    }
    return undefined;
}

const isAtEdge = ({ x, z }: Point2, { bounds: { min, max } }: TerrainModel): boolean =>
    Math.min(x - min.x, max.x - x, z - min.z, max.z - z) < AT_EDGE_M;

/** Heights of a line pulled tight from the first to the last point over all points between. */
function tautLine(distances: readonly number[], heights: readonly number[]): number[] {
    const slope = (a: number, b: number): number => (heights[b]! - heights[a]!) / (distances[b]! - distances[a]!);
    const corners: number[] = [];
    for (let i = 0; i < heights.length; i++) {
        while (corners.length > 1 && slope(corners.at(-2)!, corners.at(-1)!) <= slope(corners.at(-1)!, i)) corners.pop();
        corners.push(i);
    }
    let k = 0;
    return distances.map((d, i) => {
        if (corners[k + 1]! < i) k++;
        const [a, b] = [corners[k]!, corners[k + 1]!];
        return heights[a]! + slope(a, b) * (d - distances[a]!);
    });
}

/** The unit vector to the right of the line at point `i`. */
function rightOf(points: readonly Point2[], i: number): Point2 {
    const { x, z } = unit(points[Math.max(i - 1, 0)]!, points[Math.min(i + 1, points.length - 1)]!);
    return { x: -z, z: x };
}

/** The road on the bridges, and below it a slab with parapets and piers. */
export function buildBridges(
    bridges: readonly Bridge[],
    roads: readonly Road[],
    model: TerrainModel,
    style: RoadStyle
): { deck: DrapedSurface; solid: SolidMesh } {
    const deck = new DrapedSurfaceBuilder();
    const solid = new SolidBuilder();
    if (bridges.length > 0) {
        const projection = new LocalProjection(model.origin);
        const ways = roads
            .filter((road) => !road.bridge)
            .map((road) => ({ points: project(road.line, projection), width: style.widths[road.roadClass] }));
        for (const bridge of bridges) {
            addDeck(deck, bridge, style);
            addSlab(solid, bridge, style);
            addPiers(solid, bridge, [...ways, ...bridges.filter((other) => other !== bridge)], model, style);
        }
    }
    return { deck: deck.build(1), solid: solid.build() };
}

/** The point `across` to the right of the road at point `i`, and `up` above it. */
function cornersOf({ points, tilts, width }: Bridge): (i: number, across: number, up: number) => Vec3 {
    const rights = points.map((p, i) => {
        const right = rightOf(points, i);
        // at a bend the edge stays as far away from both pieces
        const piece = unit(p, points[i + 1] ?? { x: 2 * p.x - points[i - 1]!.x, z: 2 * p.z - points[i - 1]!.z });
        const scale = Math.min(1 / Math.max(right.z * piece.x - right.x * piece.z, 1e-6), MAX_MITER);
        return { x: right.x * scale, z: right.z * scale };
    });
    return (i, across, up) => {
        const [p, right] = [points[i]!, rights[i]!];
        // not beyond the edge of the road, where the terrain was measured
        const tilted = tilts[i]! * Math.max(Math.min(across, width / 2), -width / 2);
        return { x: p.x + right.x * across, y: p.y + tilted + up, z: p.z + right.z * across };
    };
}

function addDeck(deck: DrapedSurfaceBuilder, bridge: Bridge, style: RoadStyle): void {
    const corner = cornersOf(bridge);
    const half = bridge.width / 2;
    for (let i = 0; i + 1 < bridge.points.length; i++) {
        const [a, b, c, d] = [corner(i, -half, 0), corner(i + 1, -half, 0), corner(i + 1, half, 0), corner(i, half, 0)];
        deck.addTriangle(a, b, c, style.color);
        deck.addTriangle(a, c, d, style.color);
    }
}

function addSlab(solid: SolidBuilder, bridge: Bridge, style: RoadStyle): void {
    const corner = cornersOf(bridge);
    const rgb = hexToRgb(style.structureColor);
    const [inner, outer] = [bridge.width / 2, bridge.width / 2 + PARAPET_WIDTH_M];
    /** Cross section, clockwise seen along the bridge, and the way each of its sides faces, as `[right, up]`. */
    const section = [
        [-outer, -SLAB_M],
        [-outer, PARAPET_HEIGHT_M],
        [-inner, PARAPET_HEIGHT_M],
        [-inner, -SLAB_BELOW_ROAD_M],
        [inner, -SLAB_BELOW_ROAD_M],
        [inner, PARAPET_HEIGHT_M],
        [outer, PARAPET_HEIGHT_M],
        [outer, -SLAB_M],
    ] as const;
    const facing = [
        [-1, 0],
        [0, 1],
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, 1],
        [1, 0],
        [0, -1],
    ] as const;
    const xyz = (i: number, k: number): [number, number, number] => {
        const [across, up] = section[k % section.length]!;
        const { x, y, z } = corner(i, across, up);
        return [x, y, z];
    };
    const last = bridge.points.length - 1;
    for (let i = 0; i < last; i++) {
        const right = rightOf(bridge.points, i);
        facing.forEach(([across, up], k) => {
            addFace(solid, [xyz(i, k), xyz(i + 1, k), xyz(i + 1, k + 1), xyz(i, k + 1)], [right.x * across, up, right.z * across], rgb);
        });
    }
    for (const [i, sign] of [
        [0, -1],
        [last, 1],
    ] as const) {
        const right = rightOf(bridge.points, i);
        const outwards = [right.z * sign, 0, -right.x * sign] as const;
        // the parapets and the slab between them
        for (const face of [
            [0, 1, 2, 3],
            [4, 5, 6, 7],
            [0, 3, 4, 7],
        ]) {
            const corners = face.map((k) => xyz(i, k));
            addFace(solid, corners, outwards, rgb);
        }
    }
}

function addPiers(
    solid: SolidBuilder,
    { points, width }: Bridge,
    below: readonly { points: readonly Point2[]; width: number }[],
    model: TerrainModel,
    style: RoadStyle
): void {
    const total = lengthOf(points);
    const spans = Math.round(total / SPAN_M);
    let distance = 0;
    let next = 1;
    for (let i = 1; i < points.length && next < spans; i++) {
        const p = points[i]!;
        distance += Math.hypot(p.x - points[i - 1]!.x, p.z - points[i - 1]!.z);
        if (distance < (next * total) / spans) continue;
        next++;
        const ground = terrainHeightAt(model, p.x, p.z);
        if (p.y - ground < PIER_MIN_HEIGHT_M) continue;
        const isOnRoad = below.some((way) =>
            way.points.some((b, k) => k > 0 && distanceToSegment(p, way.points[k - 1]!, b) < way.width / 2 + PIER_ROOM_M)
        );
        if (isOnRoad) continue;
        const right = rightOf(points, i);
        const along = { x: right.z, z: -right.x };
        solid.addBox(p, along, PIER_LENGTH_M, width * PIER_WIDTH_FRACTION, ground - FOUNDATION_M, p.y - SLAB_M, style.structureColor);
    }
}
