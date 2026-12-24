import { groupRings, openRing } from './draped-surface';
import { type FeatureLayer, type Point2, SegmentBuilder, clipToBounds, dashes, densify, project, sampleSpacing } from './feature-layers';
import type { GeoPoint } from './geo';
import type { SolidMesh } from './layer-geometry';
import { LocalProjection } from './local-projection';
import { distanceToSegment, pointInRegion } from './polygon-2d';
import type { PisteStyle, RoadStyle } from './rendering-style';
import type { Road } from './road';
import type { SkiFeature } from './ski-feature';
import { type HexColor, hexToRgb } from './ski-feature-style';
import { type Rgb, SolidBuilder } from './solid-builder';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

type Xyz = readonly [number, number, number];

/** What is seen inside a tunnel mouth. */
const MOUTH_COLOR: HexColor = 0x15181c;
/** Room on both sides of the road within a portal or gallery. */
const SIDE_ROOM_M = 1;
const PORTAL_MIN_CLEAR_HEIGHT_M = 5.5;
const PORTAL_WALL_M = 1.2;
/** A portal starts this far before the end of the tunnel and reaches `PORTAL_INSIDE_M` into the slope. */
const PORTAL_OUTSIDE_M = 3;
const PORTAL_INSIDE_M = 8;
/** On a slope across the opening it starts up to this far before the end, where the ground is more level. */
const PORTAL_MAX_OUTSIDE_M = 15;
/** Ground across the opening that differs by less than this in height is level enough. */
const LEVEL_GROUND_M = 1;
/** The dark mouth lies this far behind the front of the portal. */
const MOUTH_RECESS_M = 0.5;
const ARCH_SEGMENTS = 12;
/** The body of a tunnel is drawn in pieces of at most this length. */
const TUNNEL_STEP_M = 5;
/** The ground around a portal starts this far behind its front, so that a concrete rim stays visible. */
const COVER_BEHIND_FRONT_M = 1;
/** The ground lies this much higher than the roof of the portal. */
const COVER_ABOVE_ROOF_M = 0.3;
/** The ground follows the tunnel until the slope is higher, but at most this far from its end. */
const COVER_MAX_INSIDE_M = 40;
/** Added ground falls this many metres per metre: steeper than most slopes, so that it meets them soon. */
const COVER_FALL = 1.5;
/** Beside a run or road it falls more steeply, up to this. */
const COVER_MAX_FALL = 3;
/** How far the added ground goes to the sides and behind; most of that lies below the terrain. */
const COVER_REACH_M = 20;
const COVER_DEPTH_M = COVER_REACH_M * COVER_FALL;
/** The cheeks beside the opening lean back by this part of their reach. */
const COVER_LEAN = 0.5;
/** Portals and added ground end this far before a run or road on the surface. */
const CROSSING_ROOM_M = 1;
/** At least this part of the clear height stays open above the highest ground in front of a portal. */
const MIN_OPEN_FRACTION = 0.6;
/** Points across the opening at which the ground is measured. */
const GROUND_SAMPLES = 9;
/** Walls reach this far below the ground, so that they do not float on slopes. */
const FOUNDATION_M = 4;
/** The direction of a tunnel at its mouth is taken over this length. */
const MOUTH_DIRECTION_M = 12;

const GALLERY_HEIGHT_M = 6;
/** The roof stays this far above the highest ground below it. */
const GALLERY_MIN_CLEAR_M = 1.5;
/** The walls and the edge of the roof around the dark opening at both ends. */
const GALLERY_WALL_M = 1;
/** Galleries follow the ground in pieces of this length. */
const GALLERY_STEP_M = 10;
/** The gap between the roof and the slope beside it is filled up to this width. */
const GALLERY_GAP_M = 20;
/** The fill reaches this far into the slope. */
const GALLERY_FILL_OVERLAP_M = 1;
/** The fill lies a little on the roof, so that no seam shows between them. */
const FILL_ON_ROOF_M = 0.3;
const FILL_ABOVE_ROOF_M = 0.1;
/** The opening lies this far before the end face, so that both do not flicker. */
const OPENING_OUTSIDE_M = 0.1;
/** Dashes lie a little higher than the roads. */
const DASH_ABOVE_ROADS_M = 0.75;

/** What roads look like where they do not run on the open surface (FR-FEAT-022). */
export interface RoadStructures {
    /** Portals and galleries. */
    solids: SolidMesh;
    /** Added around the portals and between galleries and the slope above them. */
    ground: Float32Array;
    /** The way of the tunnels as dashed lines on the surface above them. */
    lines: FeatureLayer;
}

/**
 * Tunnels of roads get a round portal at both ends, where they meet a road on the surface, and a dashed line above
 * them; galleries (in `roads`) become plain blocks over the road. Tunnels mapped in several pieces count as one; tunnels and galleries
 * shorter than `style.minTunnelLength` are left out.
 */
export function buildRoadStructures(
    roads: readonly Road[],
    tunnels: readonly Road[],
    model: TerrainModel,
    style: RoadStyle
): RoadStructures {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const solids = new SolidBuilder();
    const ground = new SolidBuilder();
    const lines = new SegmentBuilder(style.tunnelLineWidth);
    const obstacles = roads
        .filter((road) => !road.gallery)
        .map((road) => band(project(road.line, projection), style.widths[road.roadClass]));
    const onSurface = new Set(roads.filter((road) => !road.gallery).flatMap((road) => road.line.map(pointKey)));

    for (const { line, roadClass } of joinTunnels(tunnels, onSurface)) {
        const points = project(line, projection);
        if (lengthOf(points) < style.minTunnelLength) continue;
        const portal = roundPortal(style.widths[roadClass] + 2 * SIDE_ROOM_M);
        const open = [line[0]!, line.at(-1)!].map((end) => onSurface.has(pointKey(end)));
        const bodyAt = addTunnel({ solids, ground }, points, open, portal, model, style.structureColor, style.offset, obstacles);
        for (const piece of clipToBounds(points, model.bounds)) {
            for (const dash of dashes(piece, style.tunnelDashM)) {
                const draped = densify(dash, Math.min(spacing, TUNNEL_STEP_M)).map((p) => ({
                    ...p,
                    y: Math.max(terrainHeightAt(model, p.x, p.z), bodyAt(p)) + style.offset + DASH_ABOVE_ROADS_M,
                }));
                lines.addPolyline(draped, style.color);
            }
        }
    }
    for (const road of roads) {
        if (!road.gallery) continue;
        for (const piece of clipToBounds(project(road.line, projection), model.bounds)) {
            if (lengthOf(piece) >= style.minTunnelLength) {
                const width = style.widths[road.roadClass] + 2 * SIDE_ROOM_M;
                addGallery({ solids, ground }, piece, width, model, style.structureColor, obstacles);
            }
        }
    }
    return {
        solids: solids.build(),
        ground: ground.build().positions,
        lines: { ...lines.build(), maxViewDistance: style.tunnelMaxViewDistance },
    };
}

/** Square portals at both ends of the runs through tunnels; their dashed lines belong to `buildPistes`. */
export function buildRunPortals(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: { runs: PisteStyle; roads: RoadStyle }
): { solids: SolidMesh; ground: Float32Array } {
    const projection = new LocalProjection(model.origin);
    const solids = new SolidBuilder();
    const ground = new SolidBuilder();
    const portal = squarePortal(style.runs.tunnelWidth, style.runs.tunnelHeight);
    const obstacles = runsOnSurface(features, projection, style.runs.estimatedWidth);
    for (const run of features) {
        if (run.kind !== 'run' || !run.tunnel || run.isArea) continue;
        for (const line of run.lines) {
            const points = project(line, projection);
            if (lengthOf(points) < style.roads.minTunnelLength) continue;
            addTunnel({ solids, ground }, points, [true, true], portal, model, style.roads.structureColor, style.runs.offset, obstacles);
        }
    }
    return { solids: solids.build(), ground: ground.build().positions };
}

/** A run or road on the surface that added ground must not bury. */
interface Obstacle {
    min: Point2;
    max: Point2;
    covers: (p: Point2) => boolean;
}

function band(line: readonly Point2[], width: number): Obstacle {
    const [xs, zs] = [line.map((p) => p.x), line.map((p) => p.z)];
    return {
        min: { x: Math.min(...xs) - width / 2, z: Math.min(...zs) - width / 2 },
        max: { x: Math.max(...xs) + width / 2, z: Math.max(...zs) + width / 2 },
        covers: (p) => line.some((b, i) => i > 0 && distanceToSegment(p, line[i - 1]!, b) <= width / 2),
    };
}

function runsOnSurface(features: readonly SkiFeature[], projection: LocalProjection, width: number): Obstacle[] {
    return features.flatMap((run): Obstacle[] => {
        if (run.kind !== 'run' || run.tunnel) return [];
        const lines = run.lines.map((line) => project(line, projection));
        if (!run.isArea) return lines.map((line) => band(line, width));
        const areas = groupRings(lines.map(openRing).filter((ring) => ring.length >= 3));
        return areas.map((area) => ({ min: area.min, max: area.max, covers: (p) => pointInRegion(p, area) }));
    });
}

/** The obstacles that come within `distance` of a point, by their bounds. */
const obstaclesNear = (obstacles: readonly Obstacle[], { x, z }: Point2, distance: number): Obstacle[] =>
    obstacles.filter(({ min, max }) => x >= min.x - distance && x <= max.x + distance && z >= min.z - distance && z <= max.z + distance);

/** Metres from `start` in the direction `along` that are free of obstacles, or infinity if there are none up to `limit`. */
function freeLength(start: Point2, along: Point2, limit: number, obstacles: readonly Obstacle[]): number {
    for (let distance = 1; distance <= limit; distance++) {
        const p = { x: start.x + along.x * distance, z: start.z + along.z * distance };
        if (obstacles.some(({ covers }) => covers(p))) return Math.max(distance - CROSSING_ROOM_M, 0);
    }
    return Infinity;
}

/**
 * A tunnel along `line`: a portal with ground around it at each end that is `open`, and between the ends a solid body, seen
 * where the terrain is lower. Its height goes evenly from one end to the other. Without the height of both ends (one lies
 * outside the terrain) there are only the portals. Returns the height of the body above a point of the line, minus infinity where it is not drawn.
 */
function addTunnel(
    { solids, ground }: { solids: SolidBuilder; ground: SolidBuilder },
    line: readonly Point2[],
    open: readonly boolean[],
    shape: PortalShape,
    model: TerrainModel,
    color: HexColor,
    offset: number,
    obstacles: readonly Obstacle[]
): (p: Point2) => number {
    const hasBody = [line[0]!, line.at(-1)!].every((end) => isInside(end, model));
    const inside = hasBody ? 0 : PORTAL_INSIDE_M;
    const ends = [line, line.toReversed()].map((inwards, i) => {
        const at = inwards[0]!;
        // what lies at the end of the tunnel leads into it
        const others = obstaclesNear(obstacles, at, COVER_MAX_INSIDE_M + COVER_REACH_M).filter(({ covers }) => !covers(at));
        const freeM = freeLength(at, directionInto(inwards), COVER_MAX_INSIDE_M, others);
        const placed = open[i] ? addPortal(solids, inwards, shape, model, color, offset, { inside, freeM }) : undefined;
        const y = placed?.ground ?? terrainHeightAt(model, at.x, at.z) + offset;
        return { at, others, freeM, placed, y };
    });
    const [from, to] = [ends[0]!.y, ends[1]!.y];
    const rise = hasBody ? (to - from) / lengthOf(line) : 0;
    ends.forEach(({ others, freeM, placed }, i) => {
        // the body of the tunnel goes on right behind the portal
        const extent = { freeM, inside, maxInside: hasBody ? inside : COVER_MAX_INSIDE_M, rise: i === 0 ? rise : -rise };
        if (placed) addCover(ground, placed, shape, model, extent, others);
    });
    if (!hasBody) return () => -Infinity;
    const crossing = obstacles.filter(({ covers }) => !ends.some(({ at }) => covers(at)));
    return addTunnelBody(ground, line, { from, to }, shape, model, crossing);
}

/**
 * The body of a tunnel in the look of the terrain: as wide and high as the portals, with sides that fall like the ground
 * around them. Left out where the terrain hides it and below what crosses it on the surface.
 */
function addTunnelBody(
    ground: SolidBuilder,
    line: readonly Point2[],
    { from, to }: { from: number; to: number },
    shape: PortalShape,
    model: TerrainModel,
    obstacles: readonly Obstacle[]
): (p: Point2) => number {
    const points = densify(line, TUNNEL_STEP_M);
    const total = lengthOf(points);
    const half = shape.half + PORTAL_WALL_M;
    let gone = 0;
    const stations = points.map((p, i) => {
        if (i > 0) gone += Math.hypot(p.x - points[i - 1]!.x, p.z - points[i - 1]!.z);
        const direction = unit(points[Math.max(i - 1, 0)]!, points[Math.min(i + 1, points.length - 1)]!);
        const beside = (across: number): Point2 => ({ x: p.x - direction.z * across, z: p.z + direction.x * across });
        const roof = from + ((to - from) * gone) / total + shape.height + PORTAL_WALL_M + COVER_ABOVE_ROOF_M;
        const across = [-half, 0, half].map(beside);
        const near = obstaclesNear(obstacles, p, half + COVER_REACH_M);
        const corner = (side: number, y: number): Xyz => [beside(side).x, y, beside(side).z];
        const foot = (side: number): Xyz => {
            const sideways = { x: -direction.z * side, z: direction.x * side };
            const reach = COVER_DEPTH_M / fallBeside(beside(side * half), sideways, roof, model, near);
            return corner(side * (half + reach), roof - COVER_DEPTH_M);
        };
        return {
            direction,
            isCrossed: near.some(({ covers }) => across.some(covers)),
            roof,
            at: p,
            isBuried: across.every(({ x, z }) => terrainHeightAt(model, x, z) >= roof),
            outline: [foot(-1), corner(-half, roof), corner(half, roof), foot(1)],
        };
    });
    const isDrawn = (i: number): boolean => {
        const [a, b] = [stations[i], stations[i + 1]];
        return a !== undefined && b !== undefined && !a.isCrossed && !b.isCrossed && !(a.isBuried && b.isBuried);
    };
    const none: Rgb = [0, 0, 0];
    stations.forEach(({ outline, direction }, i) => {
        if (isDrawn(i)) {
            const next = stations[i + 1]!.outline;
            for (let k = 0; k + 1 < outline.length; k++) {
                addFace(ground, [outline[k]!, outline[k + 1]!, next[k + 1]!, next[k]!], [0, 1, 0], none);
            }
        }
        // closed where the body starts and ends
        if (isDrawn(i) !== isDrawn(i - 1)) {
            const sign = isDrawn(i) ? -1 : 1;
            addFace(ground, outline, [direction.x * sign, 0, direction.z * sign], none);
        }
    });
    const drawn = stations.filter((_, i) => isDrawn(i) || isDrawn(i - 1));
    return (p) => {
        let [nearest, roof] = [TUNNEL_STEP_M, -Infinity];
        for (const station of drawn) {
            const distance = Math.hypot(station.at.x - p.x, station.at.z - p.z);
            if (distance <= nearest) [nearest, roof] = [distance, station.roof];
        }
        return roof;
    };
}

/** Metres per metre by which added ground falls from `edge` at the height `roof`: more where an obstacle lies beside it. */
function fallBeside(edge: Point2, sideways: Point2, roof: number, model: TerrainModel, obstacles: readonly Obstacle[]): number {
    const free = freeLength(edge, sideways, COVER_REACH_M, obstacles);
    if (!Number.isFinite(free)) return COVER_FALL;
    const terrain = terrainHeightAt(model, edge.x + sideways.x * free, edge.z + sideways.z * free);
    return Math.min(Math.max((roof - terrain) / Math.max(free, 1), COVER_FALL), COVER_MAX_FALL);
}

/** Joins the pieces of a tunnel (same class, common end) unless a road on the surface meets them there. */
function joinTunnels(tunnels: readonly Road[], onSurface: ReadonlySet<string>): Pick<Road, 'line' | 'roadClass'>[] {
    const left = new Set(tunnels.filter((tunnel) => tunnel.line.length > 1));
    /** The line starting at the end of `line`, taken from the tunnels left. */
    const next = (line: readonly GeoPoint[], roadClass: Road['roadClass']): readonly GeoPoint[] | undefined => {
        const end = pointKey(line.at(-1)!);
        if (onSurface.has(end)) return undefined;
        for (const other of left) {
            if (other.roadClass !== roadClass) continue;
            const starts = pointKey(other.line[0]!) === end;
            if (!starts && pointKey(other.line.at(-1)!) !== end) continue;
            left.delete(other);
            return starts ? other.line : other.line.toReversed();
        }
        return undefined;
    };
    const joined: Pick<Road, 'line' | 'roadClass'>[] = [];
    for (const { line: first, roadClass } of tunnels) {
        const piece = [...left].find((tunnel) => tunnel.line === first);
        if (!piece) continue;
        left.delete(piece);
        let line: readonly GeoPoint[] = first;
        // forwards from the last point, then the other way round from the first
        for (let side = 0; side < 2; side++) {
            for (let more = next(line, roadClass); more; more = next(line, roadClass)) line = [...line, ...more.slice(1)];
            line = line.toReversed();
        }
        joined.push({ line, roadClass });
    }
    return joined;
}

/** Metres to the side and above the ground. */
type ProfilePoint = [across: number, up: number];

/** The cross-section of a portal. */
interface PortalShape {
    /** Half the clear width. */
    half: number;
    /** Clear height. */
    height: number;
    /** From one foot (at the height `foot`) over the top to the other one, `wall` metres outside the opening; always as many points. */
    profile: (wall: number, foot: number) => ProfilePoint[];
}

/** An arch, on straight walls where it would be too low otherwise. */
function roundPortal(width: number): PortalShape {
    const half = width / 2;
    const springing = Math.max(PORTAL_MIN_CLEAR_HEIGHT_M - half, 0);
    const profile = (wall: number, foot: number): ProfilePoint[] => {
        const radius = half + wall;
        const arch = Array.from({ length: ARCH_SEGMENTS + 1 }, (_, i): ProfilePoint => {
            const angle = Math.PI * (1 - i / ARCH_SEGMENTS);
            return [radius * Math.cos(angle), springing + radius * Math.sin(angle)];
        });
        return [[-radius, foot], ...arch, [radius, foot]];
    };
    return { half, height: springing + half, profile };
}

function squarePortal(width: number, height: number): PortalShape {
    const half = width / 2;
    const profile = (wall: number, foot: number): ProfilePoint[] => [
        [-half - wall, foot],
        [-half - wall, height + wall],
        [half + wall, height + wall],
        [half + wall, foot],
    ];
    return { half, height, profile };
}

/** The front of a portal, metres before the end of the tunnel, and the ground across its opening. */
interface PortalFront {
    outside: number;
    centre: number;
    highest: number;
    lowest: number;
}

/** The front nearest to the end of the tunnel on level ground, else the one on the most level ground. */
function portalFront(at: Point2, along: Point2, half: number, model: TerrainModel): PortalFront {
    let best: PortalFront | undefined;
    for (let outside = PORTAL_OUTSIDE_M; outside <= PORTAL_MAX_OUTSIDE_M; outside++) {
        const height = (inside: number, across: number): number =>
            terrainHeightAt(model, at.x + along.x * inside - along.z * across, at.z + along.z * inside + along.x * across);
        const heights = [-outside, MOUTH_RECESS_M - outside].flatMap((inside) =>
            Array.from({ length: GROUND_SAMPLES }, (_, i) => height(inside, half * ((2 * i) / (GROUND_SAMPLES - 1) - 1)))
        );
        const front = { outside, centre: height(-outside, 0), highest: Math.max(...heights), lowest: Math.min(...heights) };
        if (!best || front.highest - front.lowest < best.highest - best.lowest) best = front;
        if (best.highest - best.lowest <= LEVEL_GROUND_M) break;
    }
    return best!;
}

/** Where a portal stands, for the ground around it. */
interface PlacedPortal {
    /** The end of the tunnel. */
    at: Point2;
    along: Point2;
    /** The front, metres before the end. */
    outside: number;
    /** Height of the road or run in the opening. */
    ground: number;
    /** Lowest point of the walls, relative to `ground`. */
    foot: number;
}

/**
 * A concrete portal at the first point of `line`, which leads into the slope, with a dark mouth; it reaches `inside`
 * metres into the slope, at most `freeM`. It stands on the surface of the road or run, `offset` above the terrain at its front. Undefined outside the terrain.
 */
function addPortal(
    solids: SolidBuilder,
    line: readonly Point2[],
    shape: PortalShape,
    model: TerrainModel,
    color: HexColor,
    offset: number,
    { inside, freeM }: { inside: number; freeM: number }
): PlacedPortal | undefined {
    const at = line[0]!;
    if (!isInside(at, model)) return undefined;
    const along = directionInto(line);
    const { half, height, profile } = shape;
    const { outside, centre: middleGround, highest, lowest } = portalFront(at, along, half, model);
    const mouth = MOUTH_RECESS_M - outside;
    const back = Math.min(inside, freeM);
    // raised where a slope across the opening would cover too much of it; the walls go down to the lowest ground
    const ground = Math.max(middleGround, highest - height * (1 - MIN_OPEN_FRACTION)) + offset;
    const foot = lowest - ground - FOUNDATION_M;
    const [rgb, dark] = [hexToRgb(color), hexToRgb(MOUTH_COLOR)];
    /** `inside` metres into the slope, `across` to the side and `up` above the ground. */
    const point = (inside: number, across: number, up: number): Xyz => [
        at.x + along.x * inside - along.z * across,
        ground + up,
        at.z + along.z * inside + along.x * across,
    ];
    const inner = profile(0, foot);
    const outer = profile(PORTAL_WALL_M, foot);
    const outwards: Xyz = [-along.x, 0, -along.z];
    const inwards: Xyz = [along.x, 0, along.z];
    const centre: ProfilePoint = [0, height / 2];
    for (let i = 0; i + 1 < outer.length; i++) {
        const [a, b, c, d] = [outer[i]!, outer[i + 1]!, inner[i + 1]!, inner[i]!];
        const face = (inside: number, p: ProfilePoint): Xyz => point(inside, p[0], p[1]);
        const middle: ProfilePoint = [(a[0] + b[0]) / 2, Math.max((a[1] + b[1]) / 2 - centre[1], 0)];
        const away: Xyz = [-along.z * middle[0], middle[1], along.x * middle[0]];
        const front = -outside;
        addFace(solids, [face(front, a), face(front, b), face(front, c), face(front, d)], outwards, rgb);
        addFace(solids, [face(front, a), face(front, b), face(back, b), face(back, a)], away, rgb);
        addFace(solids, [face(front, d), face(front, c), face(mouth, c), face(mouth, d)], negated(away), rgb);
        addFace(solids, [face(mouth, d), face(mouth, c), face(mouth, centre)], outwards, dark);
        addFace(solids, [face(back, a), face(back, b), face(back, centre)], inwards, rgb);
    }
    // below the centre the fans above leave a triangle between the feet
    for (const [inside, r, normal, faceColor] of [
        [mouth, half, outwards, dark],
        [back, half + PORTAL_WALL_M, inwards, rgb],
    ] as const) {
        addFace(solids, [point(inside, -r, foot), point(inside, r, foot), point(inside, ...centre)], normal, faceColor);
    }
    return { at, along, outside, ground, foot };
}

/**
 * Ground around a portal that would stand on the slope as a block: level with its roof, falling to both sides (steeper where
 * an obstacle lies beside it) and, unless one crosses there, behind it. It goes on along the tunnel until the slope is higher. Whatever lies below the terrain is
 * hidden by it. Like the tunnel it rises by `rise` metres per metre.
 */
function addCover(
    cover: SolidBuilder,
    placed: PlacedPortal,
    shape: PortalShape,
    model: TerrainModel,
    { freeM, inside: portalInside, maxInside, rise }: { freeM: number; inside: number; maxInside: number; rise: number },
    obstacles: readonly Obstacle[]
): void {
    const { at, along, outside, ground, foot } = placed;
    const half = shape.half + PORTAL_WALL_M;
    const roof = ground + shape.height + PORTAL_WALL_M + COVER_ABOVE_ROOF_M;
    const point = (inside: number, across: number, y: number): Xyz => [
        at.x + along.x * inside - along.z * across,
        y,
        at.z + along.z * inside + along.x * across,
    ];
    const isBuried = (inside: number): boolean =>
        [-half, 0, half].every((across) => {
            const [x, , z] = point(inside, across, 0);
            return terrainHeightAt(model, x, z) >= roof + rise * Math.max(inside, 0);
        });
    const front = COVER_BEHIND_FRONT_M - outside;
    const end = Math.min(maxInside, freeM);
    let back = Math.min(portalInside, freeM);
    while (back < end && !isBuried(back)) back = Math.min(back + 1, end);
    if (back <= front) return;
    const backRoof = roof + rise * Math.max(back, 0);

    const low = roof - COVER_DEPTH_M;
    /** How far one side reaches: less where it has to fall more steeply to meet the terrain before an obstacle. */
    const reachTo = (side: number): number => {
        const sideways = { x: -along.z * side, z: along.x * side };
        let fall = COVER_FALL;
        for (let inside = front; inside <= back; inside++) {
            const [x, , z] = point(inside, side * half, 0);
            fall = Math.max(fall, fallBeside({ x, z }, sideways, roof, model, obstacles));
        }
        return COVER_DEPTH_M / fall;
    };
    // what crosses above the tunnel keeps its ground: the cover ends upright before it
    const behind = Number.isFinite(freeM) ? back : back + COVER_REACH_M;
    const none: Rgb = [0, 0, 0];
    const inwards: Xyz = [along.x, 1, along.z];
    addFace(
        cover,
        [point(front, -half, roof), point(back, -half, backRoof), point(back, half, backRoof), point(front, half, roof)],
        [0, 1, 0],
        none
    );
    // closes the front above the portal
    const outline = shape.profile(PORTAL_WALL_M, foot);
    const outwards: Xyz = [-along.x, 0, -along.z];
    outline.forEach(([across, up], i) => {
        const [before, beforeUp] = outline[Math.max(i - 1, 0)]!;
        if (across - before < 1e-6) return;
        const above = [point(front, before, roof), point(front, across, roof)];
        addFace(cover, [point(front, across, ground + up), point(front, before, ground + beforeUp), ...above], outwards, none);
    });
    const reaches = [-1, 1].map(reachTo);
    for (const [i, side] of [-1, 1].entries()) {
        const reach = reaches[i]!;
        const [edge, far] = [side * half, side * (half + reach)];
        const lean = front + Math.min(reach * COVER_LEAN, back - front);
        const sideways: Xyz = [-along.z * side, 0.01, along.x * side];
        addFace(
            cover,
            [point(front, edge, roof), point(back, edge, backRoof), point(behind, far, low), point(lean, far, low)],
            sideways,
            none
        );
        addFace(cover, [point(front, edge, roof), point(front, edge, ground + foot), point(lean, far, low)], outwards, none);
        if (behind === back) {
            addFace(cover, [point(back, edge, backRoof), point(back, edge, low), point(back, far, low)], inwards, none);
        }
    }
    const [left, right] = behind === back ? [half, half] : [half + reaches[0]!, half + reaches[1]!];
    addFace(
        cover,
        [point(back, -half, backRoof), point(back, half, backRoof), point(behind, right, low), point(behind, -left, low)],
        inwards,
        none
    );
}

/**
 * A plain block over the road with a flat roof and a dark opening at both ends. Added ground closes the gap between the
 * roof and the slope beside it.
 */
function addGallery(
    { solids, ground }: { solids: SolidBuilder; ground: SolidBuilder },
    line: readonly Point2[],
    width: number,
    model: TerrainModel,
    color: HexColor,
    obstacles: readonly Obstacle[]
): void {
    const points = densify(line, GALLERY_STEP_M);
    const [rgb, dark] = [hexToRgb(color), hexToRgb(MOUTH_COLOR)];
    const directions = points.map((_, i) => unit(points[Math.max(i - 1, 0)]!, points[Math.min(i + 1, points.length - 1)]!));
    /** At point `i`, `across` to the side, `up` above the road and `ahead` along it. */
    const corner = (i: number, across: number, up: number, ahead = 0): Xyz => {
        const [p, d] = [points[i]!, directions[i]!];
        return [p.x - d.z * across + d.x * ahead, terrainHeightAt(model, p.x, p.z) + up, p.z + d.x * across + d.z * ahead];
    };
    const half = width / 2 + GALLERY_WALL_M;
    /** Height of the roof at each point: higher where the slope would lift the edge of the road through it. */
    const tops = points.map((p, i) => {
        const beside = [-width / 2, width / 2].map((across) => {
            const [x, , z] = corner(i, across, 0);
            return terrainHeightAt(model, x, z);
        });
        return Math.max(GALLERY_HEIGHT_M, Math.max(...beside) - terrainHeightAt(model, p.x, p.z) + GALLERY_MIN_CLEAR_M);
    });
    for (let i = 0; i + 1 < points.length; i++) {
        const [top, nextTop] = [tops[i]!, tops[i + 1]!];
        addFace(
            solids,
            [corner(i, -half, top), corner(i + 1, -half, nextTop), corner(i + 1, half, nextTop), corner(i, half, top)],
            [0, 1, 0],
            rgb
        );
        for (const side of [-half, half]) {
            const outwards: Xyz = [-directions[i]!.z * side, 0, directions[i]!.x * side];
            const wall = [
                corner(i, side, -FOUNDATION_M),
                corner(i + 1, side, -FOUNDATION_M),
                corner(i + 1, side, nextTop),
                corner(i, side, top),
            ];
            addFace(solids, wall, outwards, rgb);
        }
    }
    for (const [i, sign] of [
        [0, -1],
        [points.length - 1, 1],
    ] as const) {
        const outwards: Xyz = [directions[i]!.x * sign, 0, directions[i]!.z * sign];
        const rectangle = (side: number, top: number, ahead: number): Xyz[] => [
            corner(i, -side, -FOUNDATION_M, ahead),
            corner(i, side, -FOUNDATION_M, ahead),
            corner(i, side, top, ahead),
            corner(i, -side, top, ahead),
        ];
        addFace(solids, rectangle(half, tops[i]!, 0), outwards, rgb);
        addFace(solids, rectangle(width / 2, GALLERY_HEIGHT_M - GALLERY_WALL_M, sign * OPENING_OUTSIDE_M), outwards, dark);
    }

    const near = points.map((p) => obstaclesNear(obstacles, p, half + GALLERY_GAP_M));
    /** Metres from the roof to where the slope beside point `i` is as high; undefined if there is none or an obstacle before it. */
    const gapAt = (i: number, side: number): number | undefined => {
        for (let gap = 0; gap <= GALLERY_GAP_M; gap++) {
            const [x, y, z] = corner(i, side * (half + gap), tops[i]!);
            if (near[i]!.some(({ covers }) => covers({ x, z }))) return undefined;
            if (terrainHeightAt(model, x, z) >= y) return gap + GALLERY_FILL_OVERLAP_M;
        }
        return undefined;
    };
    const none: Rgb = [0, 0, 0];
    for (const side of [-1, 1]) {
        const gaps = points.map((_, i) => gapAt(i, side));
        const edge = (i: number, up = tops[i]! + FILL_ABOVE_ROOF_M): Xyz => corner(i, side * (half - FILL_ON_ROOF_M), up);
        const slope = (i: number): Xyz => corner(i, side * (half + gaps[i]!), tops[i]! + FILL_ABOVE_ROOF_M);
        gaps.forEach((gap, i) => {
            if (gap === undefined) return;
            if (gaps[i + 1] !== undefined) addFace(ground, [edge(i), edge(i + 1), slope(i + 1), slope(i)], [0, 1, 0], none);
            // upright where the fill ends
            for (const sign of [-1, 1]) {
                if (gaps[i + sign] !== undefined) continue;
                const outwards: Xyz = [directions[i]!.x * sign, 0, directions[i]!.z * sign];
                addFace(ground, [edge(i), edge(i, -FOUNDATION_M), slope(i)], outwards, none);
            }
        });
    }
}

/** A convex polygon as triangles facing `normal` (its rough direction is enough). */
function addFace(solids: SolidBuilder, corners: readonly Xyz[], normal: Xyz, rgb: Rgb): void {
    for (let i = 1; i + 1 < corners.length; i++) {
        const [a, b, c] = [corners[0]!, corners[i]!, corners[i + 1]!];
        const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const facing = (uy * vz - uz * vy) * normal[0] + (uz * vx - ux * vz) * normal[1] + (ux * vy - uy * vx) * normal[2];
        if (facing >= 0) solids.addTriangle(a, b, c, rgb);
        else solids.addTriangle(a, c, b, rgb);
    }
}

const negated = ([x, y, z]: Xyz): Xyz => [-x, -y, -z];

/** The same OSM node in two ways, whose coordinates come rounded to 7 decimals. */
const pointKey = ({ lon, lat }: GeoPoint): string => `${lon.toFixed(6)},${lat.toFixed(6)}`;

const isInside = ({ x, z }: Point2, { bounds: { min, max } }: TerrainModel): boolean =>
    x >= min.x && x <= max.x && z >= min.z && z <= max.z;

function lengthOf(points: readonly Point2[]): number {
    let length = 0;
    for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
    return length;
}

function unit(a: Point2, b: Point2): Point2 {
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
}

/** From the first point towards the first one at least `MOUTH_DIRECTION_M` away. */
function directionInto(line: readonly Point2[]): Point2 {
    const start = line[0]!;
    const ahead = line.find((p) => Math.hypot(p.x - start.x, p.z - start.z) >= MOUTH_DIRECTION_M) ?? line.at(-1)!;
    return unit(start, ahead);
}
