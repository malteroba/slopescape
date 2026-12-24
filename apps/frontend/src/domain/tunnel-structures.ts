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
/** The ground around a portal starts this far behind its front, so that a concrete rim stays visible. */
const COVER_BEHIND_FRONT_M = 1;
/** The ground lies this much higher than the roof of the portal. */
const COVER_ABOVE_ROOF_M = 0.3;
/** The ground follows the tunnel until the slope is higher, but at most this far from its end. */
const COVER_MAX_INSIDE_M = 40;
/** Added ground falls this many metres per metre: steeper than most slopes, so that it meets them soon. */
const COVER_FALL = 1.5;
/** How far the added ground goes to the sides and behind; most of that lies below the terrain. */
const COVER_REACH_M = 20;
/** The cheeks beside the opening lean back by this part of their reach. */
const COVER_LEAN = 0.5;
/** The portal and its ground end this far before a run that crosses above the tunnel. */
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
/** The walls and the edge of the roof around the dark opening at both ends. */
const GALLERY_WALL_M = 1;
/** Galleries follow the ground in pieces of this length. */
const GALLERY_STEP_M = 10;
/** The opening lies this far before the end face, so that both do not flicker. */
const OPENING_OUTSIDE_M = 0.1;
/** Dashes lie a little higher than the roads. */
const DASH_ABOVE_ROADS_M = 0.75;

/** What roads look like where they do not run on the open surface (FR-FEAT-022). */
export interface RoadStructures {
    /** Portals and galleries. */
    solids: SolidMesh;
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
    const lines = new SegmentBuilder(style.tunnelLineWidth);
    const onSurface = new Set(roads.filter((road) => !road.gallery).flatMap((road) => road.line.map(pointKey)));

    for (const { line, roadClass } of joinTunnels(tunnels, onSurface)) {
        const points = project(line, projection);
        if (lengthOf(points) < style.minTunnelLength) continue;
        const portal = roundPortal(style.widths[roadClass] + 2 * SIDE_ROOM_M);
        if (onSurface.has(pointKey(line[0]!))) addPortal(solids, points, portal, model, style.structureColor);
        if (onSurface.has(pointKey(line.at(-1)!))) addPortal(solids, points.toReversed(), portal, model, style.structureColor);
        for (const piece of clipToBounds(points, model.bounds)) {
            for (const dash of dashes(piece, style.tunnelDashM)) {
                const draped = densify(dash, spacing).map((p) => ({
                    ...p,
                    y: terrainHeightAt(model, p.x, p.z) + style.offset + DASH_ABOVE_ROADS_M,
                }));
                lines.addPolyline(draped, style.color);
            }
        }
    }
    for (const road of roads) {
        if (!road.gallery) continue;
        for (const piece of clipToBounds(project(road.line, projection), model.bounds)) {
            if (lengthOf(piece) >= style.minTunnelLength) {
                addGallery(solids, piece, style.widths[road.roadClass] + 2 * SIDE_ROOM_M, model, style.structureColor);
            }
        }
    }
    return { solids: solids.build(), lines: { ...lines.build(), maxViewDistance: style.tunnelMaxViewDistance } };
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
    const crossing = runsOnSurface(features, projection, style.runs.estimatedWidth);
    for (const run of features) {
        if (run.kind !== 'run' || !run.tunnel || run.isArea) continue;
        for (const line of run.lines) {
            const points = project(line, projection);
            if (lengthOf(points) < style.roads.minTunnelLength) continue;
            for (const inwards of [points, points.toReversed()]) {
                const freeM = freeLength(inwards, crossing);
                const placed = addPortal(solids, inwards, portal, model, style.roads.structureColor, freeM);
                if (placed) addCover(ground, placed, portal, model, freeM);
            }
        }
    }
    return { solids: solids.build(), ground: ground.build().positions };
}

/** Tells whether a run on the surface covers a point. */
function runsOnSurface(features: readonly SkiFeature[], projection: LocalProjection, width: number): ((p: Point2) => boolean)[] {
    return features.flatMap((run) => {
        if (run.kind !== 'run' || run.tunnel) return [];
        const lines = run.lines.map((line) => project(line, projection));
        if (run.isArea)
            return groupRings(lines.map(openRing).filter((ring) => ring.length >= 3)).map((r) => (p: Point2) => pointInRegion(p, r));
        return lines.map((line) => (p: Point2) => line.some((b, i) => i > 0 && distanceToSegment(p, line[i - 1]!, b) <= width / 2));
    });
}

/** How far the ground above the tunnel is free of runs, from the first point of `line`; runs lying there go on into it. */
function freeLength(line: readonly Point2[], runs: readonly ((p: Point2) => boolean)[]): number {
    const [start, along] = [line[0]!, directionInto(line)];
    const others = runs.filter((covers) => !covers(start));
    for (let inside = 1; inside <= COVER_MAX_INSIDE_M; inside++) {
        const p = { x: start.x + along.x * inside, z: start.z + along.z * inside };
        if (others.some((covers) => covers(p))) return Math.max(inside - CROSSING_ROOM_M, 0);
    }
    return Infinity;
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
 * A concrete portal at the first point of `line`, which leads into the slope, with a dark mouth; it reaches at most `freeM`
 * into the slope. Undefined outside the terrain.
 */
function addPortal(
    solids: SolidBuilder,
    line: readonly Point2[],
    shape: PortalShape,
    model: TerrainModel,
    color: HexColor,
    freeM = Infinity
): PlacedPortal | undefined {
    const at = line[0]!;
    if (!isInside(at, model)) return undefined;
    const along = directionInto(line);
    const { half, height, profile } = shape;
    const { outside, centre: middleGround, highest, lowest } = portalFront(at, along, half, model);
    const mouth = MOUTH_RECESS_M - outside;
    const back = Math.min(PORTAL_INSIDE_M, freeM);
    // raised where a slope across the opening would cover too much of it; the walls go down to the lowest ground
    const ground = Math.max(middleGround, highest - height * (1 - MIN_OPEN_FRACTION));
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
 * Ground around a portal that would stand on the slope as a block: level with its roof, falling to both sides and, unless a
 * run crosses there, behind it. It goes on along the tunnel until the slope is higher. Whatever lies below the terrain is
 * hidden by it.
 */
function addCover(cover: SolidBuilder, placed: PlacedPortal, shape: PortalShape, model: TerrainModel, freeM: number): void {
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
            return terrainHeightAt(model, x, z) >= roof;
        });
    const front = COVER_BEHIND_FRONT_M - outside;
    const end = Math.min(COVER_MAX_INSIDE_M, freeM);
    let back = Math.min(PORTAL_INSIDE_M, freeM);
    while (back < end && !isBuried(back)) back = Math.min(back + 1, end);
    if (back <= front) return;

    const low = roof - COVER_REACH_M * COVER_FALL;
    const lean = front + Math.min(COVER_REACH_M * COVER_LEAN, back - front);
    // a run crossing above the tunnel keeps its ground: the cover ends upright before it
    const behind = Number.isFinite(freeM) ? back : back + COVER_REACH_M;
    const none: Rgb = [0, 0, 0];
    const inwards: Xyz = [along.x, 1, along.z];
    addFace(
        cover,
        [point(front, -half, roof), point(back, -half, roof), point(back, half, roof), point(front, half, roof)],
        [0, 1, 0],
        none
    );
    for (const side of [-1, 1]) {
        const [edge, far] = [side * half, side * (half + COVER_REACH_M)];
        const sideways: Xyz = [-along.z * side * COVER_FALL, 1, along.x * side * COVER_FALL];
        addFace(cover, [point(front, edge, roof), point(back, edge, roof), point(behind, far, low), point(lean, far, low)], sideways, none);
        addFace(cover, [point(front, edge, roof), point(front, edge, ground + foot), point(lean, far, low)], [-along.x, 0, -along.z], none);
        if (behind === back) {
            addFace(cover, [point(back, edge, roof), point(back, edge, low), point(back, far, low)], inwards, none);
        }
    }
    const width = behind === back ? half : half + COVER_REACH_M;
    addFace(
        cover,
        [point(back, -half, roof), point(back, half, roof), point(behind, width, low), point(behind, -width, low)],
        inwards,
        none
    );
}

/** A plain block over the road with a flat roof and a dark opening at both ends. */
function addGallery(solids: SolidBuilder, line: readonly Point2[], width: number, model: TerrainModel, color: HexColor): void {
    const points = densify(line, GALLERY_STEP_M);
    const [rgb, dark] = [hexToRgb(color), hexToRgb(MOUTH_COLOR)];
    const directions = points.map((_, i) => unit(points[Math.max(i - 1, 0)]!, points[Math.min(i + 1, points.length - 1)]!));
    /** At point `i`, `across` to the side, `up` above the road and `ahead` along it. */
    const corner = (i: number, across: number, up: number, ahead = 0): Xyz => {
        const [p, d] = [points[i]!, directions[i]!];
        return [p.x - d.z * across + d.x * ahead, terrainHeightAt(model, p.x, p.z) + up, p.z + d.x * across + d.z * ahead];
    };
    const half = width / 2 + GALLERY_WALL_M;
    for (let i = 0; i + 1 < points.length; i++) {
        const top = GALLERY_HEIGHT_M;
        addFace(solids, [corner(i, -half, top), corner(i + 1, -half, top), corner(i + 1, half, top), corner(i, half, top)], [0, 1, 0], rgb);
        for (const side of [-half, half]) {
            const outwards: Xyz = [-directions[i]!.z * side, 0, directions[i]!.x * side];
            const wall = [
                corner(i, side, -FOUNDATION_M),
                corner(i + 1, side, -FOUNDATION_M),
                corner(i + 1, side, top),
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
        addFace(solids, rectangle(half, GALLERY_HEIGHT_M, 0), outwards, rgb);
        addFace(solids, rectangle(width / 2, GALLERY_HEIGHT_M - GALLERY_WALL_M, sign * OPENING_OUTSIDE_M), outwards, dark);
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
