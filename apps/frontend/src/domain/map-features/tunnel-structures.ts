import { type FeatureLayer, SegmentBuilder } from '@/domain/geometry/line-segments';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { distanceToSegment, pointInRegion } from '@/domain/geometry/polygon-2d';
import { clipToBounds, dashes, densify, project } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Building } from '@/domain/map-data/building';
import type { Road } from '@/domain/map-data/road';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { type HexColor, type Rgb, hexToRgb } from '@/domain/shared/color';
import type { GeoPoint } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { PisteStyle, RoadStyle } from '@/domain/style/rendering-style';
import { groupRings, openRing } from '@/domain/terrain/draped-surface';
import { type TerrainModel, sampleSpacing, terrainHeightAt } from '@/domain/terrain/terrain-model';

type Xyz = readonly [number, number, number];

/** What is seen inside a tunnel mouth. */
const MOUTH_COLOR: HexColor = 0x15181c;
/** Room on both sides of the road within a portal or gallery. */
const SIDE_ROOM_M = 1;
/** Portals are this high, wide ones by `PORTAL_EXTRA_HEIGHT_M` higher than a semicircle, where the slope is high enough. */
const PORTAL_CLEAR_HEIGHT_M = 8;
const PORTAL_EXTRA_HEIGHT_M = 2;
/** They are lower, down to this or a semicircle, where the slope would not reach their roof otherwise. */
const PORTAL_MIN_CLEAR_HEIGHT_M = 5.5;
const PORTAL_HEIGHT_STEP_M = 0.5;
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
/** Runs and roads reach this far under the dark of a portal or ramp, so that no gap shows where they meet it at an angle. */
const BAND_OVERLAP_M = 5;
/** They are cut there to this accuracy. */
const SHORTEN_STEP_M = 0.25;
/** The strip before a tunnel under level ground. */
const RAMP_LENGTH_M = 16;
const RAMP_STEPS = 8;
/** No buildings on the road this far before a tunnel, e.g. its service buildings, whose place on the drawn road is wrong. */
const BUILDING_FREE_M = 40;
/** The kerb is this high at the end of the tunnel, and lower where the ramp starts. */
const RAMP_KERB_HEIGHT_M = 1.5;
const RAMP_ABOVE_SURFACE_M = 0.4;
const RAMP_OVERLAP_STEP_M = 0.1;
/** The added ground lies at least this much higher than the arch of the portal. */
const COVER_ABOVE_ROOF_M = 0.5;
/** A portal needs a slope that reaches the ground above its roof within this many times the height of that; about 18°. */
const MAX_DISTANCE_PER_HEIGHT = 3;
/** The same where the tube beside it has a portal, so that both look the same. */
const MAX_DISTANCE_PER_HEIGHT_BESIDE = 4;
/** Slopes are looked at up to this far from the end of the tunnel. */
const MAX_INSIDE_M = 60;
/** A portal stands upright where that distance is at most this many times the height; from about 38°. */
const UPRIGHT_DISTANCE_PER_HEIGHT = 1.3;
/** On less steep slopes it leans back by this part of the rest, up to `MAX_LEAN`, both in metres per metre of height. */
const LEAN_FRACTION = 0.6;
const MAX_LEAN = 1;
/** The dark surface in a leaning opening consists of this many strips and lies at least this far above road or run. */
const OPENING_STEPS = 10;
const OPENING_ABOVE_SURFACE_M = 0.3;
const OPENING_START_STEP_M = 0.1;
/** The terrain in front of a leaning portal stays at least this much behind its opening, as a part of the distance. */
const LEAN_BEFORE_TERRAIN = 0.9;
/** The ground above a portal rises into the slope by up to this part of the steepness of that. */
const COVER_RISE_FRACTION = 0.6;
/** It stays this far behind the opening of a leaning portal. */
const COVER_BEHIND_OPENING_M = 1;
/** Tubes whose ends lie this close to each other belong together. */
const TUBE_DISTANCE_M = 45;
/** Added ground falls this many metres per metre to the sides and behind. */
const COVER_FALL = 1.2;
/** It rises this steeply beside obstacles and from its outer edge. */
const COVER_MAX_FALL = 2.5;
/** From the front of the portal it rises more steeply, so that little of the bare arch shows. */
const COVER_FRONT_FALL = 4;
/** How far the added ground goes to the sides of the portal and behind it. */
const COVER_REACH_M = 24;
/** Size of the facets, a compromise between the shape of the arch and the large facets of the terrain. */
const COVER_STEP_M = 4;
/** Added ground and terrain pass into each other where their heights differ by less than this. */
const COVER_BLEND_M = 6;
/** The edge of the added ground lies this far below the terrain. */
const COVER_EDGE_BELOW_M = 0.3;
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
    /** The dark openings of leaning portals, and the ramps of tunnels under level ground: without snow. */
    openings: SolidMesh;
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
    const openings = new SolidBuilder();
    const ground = new SolidBuilder();
    const lines = new SegmentBuilder(style.tunnelLineWidth, 1, { onTerrain: true });
    const obstacles = roadsOnSurface(roads, projection, style);
    const ends = roadTunnelEnds(roads, tunnels, projection, style);

    for (const { line } of joinTunnels(tunnels, surfacePoints(roads))) {
        const points = project(line, projection);
        if (lengthOf(points) < style.minTunnelLength) continue;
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
    addTunnelEnds(
        { solids, openings, ground },
        findPortals(ends, model, style.offset, obstacles),
        model,
        style.structureColor,
        style.offset
    );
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
        openings: { ...openings.build(), onGround: true },
        ground: ground.build().positions,
        lines: { ...lines.build(), maxViewDistance: style.tunnelMaxViewDistance },
    };
}

/** Round portals at both ends of the runs through tunnels; their dashed lines belong to `buildPistes`. */
export function buildRunPortals(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: { runs: PisteStyle; roads: RoadStyle }
): Omit<RoadStructures, 'lines'> {
    const projection = new LocalProjection(model.origin);
    const solids = new SolidBuilder();
    const openings = new SolidBuilder();
    const ground = new SolidBuilder();
    const obstacles = runsOnSurface(features, projection, style.runs.estimatedWidth);
    const ends = runTunnelEnds(features, projection, style);
    const found = findPortals(ends, model, style.runs.offset, obstacles);
    addTunnelEnds({ solids, openings, ground }, found, model, style.roads.structureColor, style.runs.offset);
    return { solids: solids.build(), openings: { ...openings.build(), onGround: true }, ground: ground.build().positions };
}

/**
 * The runs on the surface, shortened to where the portals and ramps start: their bands are wider than the portals and would
 * show beside and behind them, and they would cover the ramps when seen from afar.
 */
export function shortenRunsToPortals(
    features: readonly SkiFeature[],
    model: TerrainModel,
    style: { runs: PisteStyle; roads: RoadStyle }
): SkiFeature[] {
    const projection = new LocalProjection(model.origin);
    const obstacles = runsOnSurface(features, projection, style.runs.estimatedWidth);
    const shorten = shortener(findPortals(runTunnelEnds(features, projection, style), model, style.runs.offset, obstacles), projection);
    return features.map((run) => {
        if (run.kind !== 'run' || run.tunnel || run.isArea) return run;
        return { ...run, lines: run.lines.map(shorten).filter((line) => line.length > 1) };
    });
}

/** The same for the roads on the surface. */
export function shortenRoadsToPortals(roads: readonly Road[], tunnels: readonly Road[], model: TerrainModel, style: RoadStyle): Road[] {
    const projection = new LocalProjection(model.origin);
    const found = findPortals(
        roadTunnelEnds(roads, tunnels, projection, style),
        model,
        style.offset,
        roadsOnSurface(roads, projection, style)
    );
    const shorten = shortener(found, projection);
    return roads.map((road) => ({ ...road, line: shorten(road.line) })).filter(({ line }) => line.length > 1);
}

/** Cuts off both ends of a line as far as they lie in a portal or ramp. */
function shortener(found: readonly FoundPortal[], projection: LocalProjection): (line: readonly GeoPoint[]) => readonly GeoPoint[] {
    const isTaken = ({ x, z }: Point2): boolean =>
        found.some(({ half, placed: { at, along, outside }, fit }) => {
            const [dx, dz] = [x - at.x, z - at.z];
            const inside = dx * along.x + dz * along.z;
            const front = (fit ? MOUTH_RECESS_M - outside : -RAMP_LENGTH_M) + BAND_OVERLAP_M;
            return inside > front && inside < PORTAL_INSIDE_M && Math.abs(dz * along.x - dx * along.z) < half;
        });
    const shortenStart = (line: readonly GeoPoint[]): readonly GeoPoint[] => {
        const points = project(line, projection);
        for (let i = 0; i < points.length; i++) {
            if (isTaken(points[i]!)) continue;
            if (i === 0) return line;
            // from the last point in the portal to the first one before it
            const [a, b] = [points[i - 1]!, points[i]!];
            const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SHORTEN_STEP_M);
            const share = (k: number): Point2 => ({ x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps });
            let k = 1;
            while (k < steps && isTaken(share(k))) k++;
            const [from, to] = [line[i - 1]!, line[i]!];
            const cut = { lon: from.lon + ((to.lon - from.lon) * k) / steps, lat: from.lat + ((to.lat - from.lat) * k) / steps };
            return k === steps ? line.slice(i) : [cut, ...line.slice(i)];
        }
        return [];
    };
    return (line) => {
        if (found.length === 0) return line;
        const fromEnd = shortenStart(shortenStart(line).toReversed());
        return fromEnd.toReversed();
    };
}

/** The ends of the long enough road tunnels that meet a road on the surface. */
function roadTunnelEnds(roads: readonly Road[], tunnels: readonly Road[], projection: LocalProjection, style: RoadStyle): TunnelEnd[] {
    const onSurface = surfacePoints(roads);
    return joinTunnels(tunnels, onSurface).flatMap(({ line, roadClass }) => {
        const points = project(line, projection);
        if (lengthOf(points) < style.minTunnelLength) return [];
        const half = style.widths[roadClass] / 2 + SIDE_ROOM_M;
        return [
            { end: line[0]!, line: points, half },
            { end: line.at(-1)!, line: points.toReversed(), half },
        ].filter(({ end }) => onSurface.has(pointKey(end)));
    });
}

const surfacePoints = (roads: readonly Road[]): Set<string> =>
    new Set(roads.filter((road) => !road.gallery).flatMap((road) => road.line.map(pointKey)));

const roadsOnSurface = (roads: readonly Road[], projection: LocalProjection, style: RoadStyle): Obstacle[] =>
    roads.filter((road) => !road.gallery).map((road) => band(project(road.line, projection), style.widths[road.roadClass]));

/** Both ends of the runs through tunnels that are long enough. */
function runTunnelEnds(
    features: readonly SkiFeature[],
    projection: LocalProjection,
    style: { runs: PisteStyle; roads: RoadStyle }
): TunnelEnd[] {
    const half = style.runs.tunnelWidth / 2;
    return features
        .flatMap((run) => (run.kind === 'run' && run.tunnel && !run.isArea ? run.lines : []))
        .map((line) => project(line, projection))
        .filter((points) => lengthOf(points) >= style.roads.minTunnelLength)
        .flatMap((points) => [points, points.toReversed()].map((line) => ({ line, half })));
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

/** The end of a tunnel at the first point of `line`, which leads into it. */
interface TunnelEnd {
    line: readonly Point2[];
    /** Half the clear width. */
    half: number;
}

/** Portals with ground around them, and ramps where `found` has no portal. */
function addTunnelEnds(
    { solids, openings, ground }: { solids: SolidBuilder; openings: SolidBuilder; ground: SolidBuilder },
    found: readonly FoundPortal[],
    model: TerrainModel,
    color: HexColor,
    offset: number
): void {
    const ramps: Ramp[] = [];
    for (const { half, placed, others, freeM, fit } of found) {
        if (!fit) {
            ramps.push({ at: placed.at, along: placed.along, half, color, offset });
            continue;
        }
        const front = -placed.outside + fit.lean * (fit.shape.height + PORTAL_WALL_M);
        addPortal(
            { solids, openings },
            placed,
            fit,
            model,
            offset,
            color,
            Math.max(Math.min(PORTAL_INSIDE_M, freeM), front + PORTAL_WALL_M)
        );
        addCover(ground, placed, fit, model, others);
    }
    addRamps(openings, ramps, model);
}

/** A tunnel end within the terrain. */
interface FoundPortal {
    half: number;
    placed: PlacedPortal;
    /** The obstacles near it. */
    others: Obstacle[];
    /** Metres into the slope without obstacles. */
    freeM: number;
    /** Undefined where a ramp takes the place of the portal. */
    fit?: PortalFit;
}

/** How a portal is fitted into the slope behind it. */
interface PortalFit {
    shape: PortalShape;
    /** The opening leans back by this many metres per metre of height. */
    lean: number;
    /** The ground above the portal rises by this many metres per metre … */
    rise: number;
    /** … up to here, metres into the slope from the end of the tunnel, where the terrain is as high. */
    back: number;
}

/**
 * Fits a portal into the slope at each end within the terrain, by its steepness: upright on steep slopes, leaning back on
 * less steep ones; none on level ground or where something crosses before the terrain is above the roof, as it would
 * stand there as a block. It is as high as the slope allows. Tubes side by side get the same, a portal or none.
 */
function findPortals(ends: readonly TunnelEnd[], model: TerrainModel, offset: number, obstacles: readonly Obstacle[]): FoundPortal[] {
    const found = ends.filter(({ line }) => isInside(line[0]!, model)).map((end) => findEnd(end, model, offset, obstacles));
    return found.map((end) => {
        const tubes = found.filter((other) => isBeside(end.placed, other.placed));
        const steps = Math.max(...tubes.map(({ half }) => (maxHeight(half) - minHeight(half)) / PORTAL_HEIGHT_STEP_M));
        for (let k = 0; k <= Math.ceil(steps); k++) {
            const heightOf = (half: number): number => Math.max(maxHeight(half) - k * PORTAL_HEIGHT_STEP_M, minHeight(half));
            const distances = tubes.map((tube) => {
                const roof = coverHeight(heightOf(tube.half));
                return distanceTo(tube, roof, model) / roof;
            });
            if (Math.min(...distances) > MAX_DISTANCE_PER_HEIGHT || Math.max(...distances) > MAX_DISTANCE_PER_HEIGHT_BESIDE) continue;
            return { ...end, fit: fitPortal(end, roundPortal(end.half, heightOf(end.half)), model) };
        }
        return end;
    });
}

const maxHeight = (half: number): number => Math.max(half + PORTAL_EXTRA_HEIGHT_M, PORTAL_CLEAR_HEIGHT_M);
const minHeight = (half: number): number => Math.max(half, PORTAL_MIN_CLEAR_HEIGHT_M);

/** Whether two ends lie close together and lead the same way; also true for an end and itself. */
const isBeside = (a: PlacedPortal, b: PlacedPortal): boolean =>
    Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z) <= TUBE_DISTANCE_M && a.along.x * b.along.x + a.along.z * b.along.z > 0.8;

function findEnd({ line, half }: TunnelEnd, model: TerrainModel, offset: number, obstacles: readonly Obstacle[]): FoundPortal {
    const at = line[0]!;
    const placed = placePortal(line, half, model, offset);
    const { along, outside } = placed;
    // what lies between the front of the portal and the end of the tunnel leads into it
    const mouth = Array.from({ length: outside + 1 }, (_, before) => ({ x: at.x - along.x * before, z: at.z - along.z * before }));
    const others = obstaclesNear(obstacles, at, MAX_INSIDE_M + COVER_REACH_M).filter(({ covers }) => !mouth.some(covers));
    return { half, placed, others, freeM: Math.min(freeLength(at, along, MAX_INSIDE_M, others), MAX_INSIDE_M) };
}

/** Metres from the front of the portal to where the terrain above the tunnel lies `up` above the road or run, `rise` higher per metre; infinity if it does not. */
function distanceTo({ placed, freeM }: FoundPortal, up: number, model: TerrainModel, rise = 0): number {
    const { at, along, outside, ground } = placed;
    for (let distance = 0; distance <= outside + freeM; distance++) {
        const inside = distance - outside;
        const terrain = terrainHeightAt(model, at.x + along.x * inside, at.z + along.z * inside);
        if (terrain >= ground + up + rise * distance) return distance;
    }
    return Infinity;
}

function fitPortal(end: FoundPortal, shape: PortalShape, model: TerrainModel): PortalFit {
    const roof = coverHeight(shape.height);
    const distance = distanceTo(end, roof, model);
    let lean = Math.min(Math.max(distance / roof - UPRIGHT_DISTANCE_PER_HEIGHT, 0) * LEAN_FRACTION, MAX_LEAN);
    for (let up = 1; up <= roof; up++) lean = Math.min(lean, (distanceTo(end, up, model) / up) * LEAN_BEFORE_TERRAIN);
    // the more the ground rises, the smoother it passes into the slope, but it has to meet that
    for (let fraction = COVER_RISE_FRACTION; fraction > 0; fraction -= COVER_RISE_FRACTION / 4) {
        const rise = (fraction * roof) / Math.max(distance, roof);
        const met = distanceTo(end, roof, model, rise);
        if (met <= MAX_DISTANCE_PER_HEIGHT_BESIDE * roof) return { shape, lean, rise, back: met - end.placed.outside };
    }
    return { shape, lean, rise: 0, back: distance - end.placed.outside };
}

/** Height of the ground above a portal of the clear height `height`. */
const coverHeight = (height: number): number => height + PORTAL_WALL_M + COVER_ABOVE_ROOF_M;

/** A dark strip on the surface before the end of a tunnel, within a kerb that rises towards it. */
interface Ramp {
    /** The end of the tunnel. */
    at: Point2;
    /** Into the tunnel. */
    along: Point2;
    half: number;
    color: HexColor;
    /** Height of the surface of the road or run above the terrain. */
    offset: number;
}

/** Ramps of tubes side by side may overlap: they share the strip then, without a kerb in it. */
function addRamps(solids: SolidBuilder, ramps: readonly Ramp[], model: TerrainModel): void {
    ramps.forEach((ramp, i) => {
        const near = ramps.filter(({ at }, k) => k !== i && Math.hypot(at.x - ramp.at.x, at.z - ramp.at.z) < 2 * RAMP_LENGTH_M + ramp.half);
        const isCovered = ({ x, z }: Point2): boolean =>
            near.some(({ at, along, half }) => {
                const before = -((x - at.x) * along.x + (z - at.z) * along.z);
                return before >= 0 && before <= RAMP_LENGTH_M && Math.abs((z - at.z) * along.x - (x - at.x) * along.z) < half;
            });
        // the later one lies a little lower, so that they do not flicker
        const lower = near.filter((other) => ramps.indexOf(other) < i).length * RAMP_OVERLAP_STEP_M;
        addRamp(solids, { ...ramp, offset: ramp.offset - Math.min(lower, RAMP_ABOVE_SURFACE_M / 2) }, model, isCovered);
    });
}

function addRamp(
    ramps: SolidBuilder,
    { at, along, half, color, offset }: Ramp,
    model: TerrainModel,
    isCovered: (p: Point2) => boolean
): void {
    const [light, dark] = [hexToRgb(color), hexToRgb(MOUTH_COLOR)];
    /** `before` metres before the end, on the surface of the road or run or `up` above it. */
    const point = (before: number, across: number, up: number): Xyz => {
        const [x, z] = [at.x - along.x * before - along.z * across, at.z - along.z * before + along.x * across];
        return [x, terrainHeightAt(model, x, z) + offset + up, z];
    };
    const step = RAMP_LENGTH_M / RAMP_STEPS;
    const kerbAt = (before: number): number => RAMP_KERB_HEIGHT_M * (1 - (before / RAMP_LENGTH_M) * 0.8);
    const widths = Array.from({ length: GROUND_SAMPLES }, (_, i) => half * ((2 * i) / (GROUND_SAMPLES - 1) - 1));
    const inwards: Xyz = [along.x, 0, along.z];
    for (let k = 0; k < RAMP_STEPS; k++) {
        const [far, near] = [RAMP_LENGTH_M - k * step, RAMP_LENGTH_M - (k + 1) * step];
        for (let i = 0; i + 1 < widths.length; i++) {
            const [a, b] = [widths[i]!, widths[i + 1]!];
            const up = RAMP_ABOVE_SURFACE_M;
            addFace(ramps, [point(far, a, up), point(far, b, up), point(near, b, up), point(near, a, up)], [0, 1, 0], dark);
        }
        for (const side of [-1, 1]) {
            const [inner, outer] = [side * half, side * (half + PORTAL_WALL_M)];
            const [x, , z] = point((far + near) / 2, (inner + outer) / 2, 0);
            if (isCovered({ x, z })) continue;
            const outwards: Xyz = [-along.z * side, 0, along.x * side];
            const [farUp, nearUp] = [kerbAt(far), kerbAt(near)];
            const low = -offset - FOUNDATION_M;
            addFace(
                ramps,
                [point(far, inner, farUp), point(far, outer, farUp), point(near, outer, nearUp), point(near, inner, nearUp)],
                [0, 1, 0],
                light
            );
            addFace(
                ramps,
                [point(far, outer, low), point(near, outer, low), point(near, outer, nearUp), point(far, outer, farUp)],
                outwards,
                light
            );
            addFace(
                ramps,
                [point(far, inner, low), point(near, inner, low), point(near, inner, nearUp), point(far, inner, farUp)],
                negated(outwards),
                light
            );
            if (k === 0) {
                addFace(
                    ramps,
                    [point(far, inner, low), point(far, outer, low), point(far, outer, farUp), point(far, inner, farUp)],
                    negated(inwards),
                    light
                );
            }
        }
    }
    // the wall across the end of the ramp
    const outerHalf = half + PORTAL_WALL_M;
    const across = [-outerHalf, ...widths, outerHalf];
    for (let i = 0; i + 1 < across.length; i++) {
        const [a, b] = [across[i]!, across[i + 1]!];
        const [up, low, back] = [RAMP_KERB_HEIGHT_M, -offset - FOUNDATION_M, -PORTAL_WALL_M];
        addFace(ramps, [point(0, a, up), point(0, b, up), point(back, b, up), point(back, a, up)], [0, 1, 0], light);
        addFace(ramps, [point(0, a, low), point(0, b, low), point(0, b, up), point(0, a, up)], negated(inwards), dark);
        addFace(ramps, [point(back, a, low), point(back, b, low), point(back, b, up), point(back, a, up)], inwards, light);
    }
    for (const side of [-1, 1]) {
        const [edge, low, up] = [side * outerHalf, -offset - FOUNDATION_M, RAMP_KERB_HEIGHT_M];
        const wall = [point(0, edge, low), point(-PORTAL_WALL_M, edge, low), point(-PORTAL_WALL_M, edge, up), point(0, edge, up)];
        addFace(ramps, wall, [-along.z * side, 0, along.x * side], light);
    }
}

/** The buildings without those on the road in front of a tunnel, which would stand in the opening. */
export function withoutBuildingsInPortals(
    buildings: readonly Building[],
    roads: readonly Road[],
    tunnels: readonly Road[],
    model: TerrainModel,
    style: RoadStyle
): Building[] {
    const projection = new LocalProjection(model.origin);
    const onSurface = surfacePoints(roads);
    const mouths = joinTunnels(tunnels, onSurface).flatMap(({ line, roadClass }) => {
        const points = project(line, projection);
        if (lengthOf(points) < style.minTunnelLength) return [];
        return [points, points.toReversed()]
            .filter((_, i) => onSurface.has(pointKey(line.at(-i)!)))
            .map((inwards) => ({ at: inwards[0]!, along: directionInto(inwards), half: style.widths[roadClass] / 2 }));
    });
    return buildings.filter(({ shape }) => {
        if (shape.type !== 'footprint' || mouths.length === 0) return true;
        const ring = project(shape.ring, projection);
        const mean = (axis: 'x' | 'z'): number => ring.reduce((sum, p) => sum + p[axis], 0) / ring.length;
        const centre = { x: mean('x'), z: mean('z') };
        return !mouths.some(({ at, along, half }) => {
            const [dx, dz] = [centre.x - at.x, centre.z - at.z];
            const inside = dx * along.x + dz * along.z;
            return inside >= -BUILDING_FREE_M && inside <= PORTAL_INSIDE_M && Math.abs(dz * along.x - dx * along.z) <= half;
        });
    });
}

/** Joins the pieces of a tunnel (same class, common end) unless a road on the surface meets them there. */
export function joinTunnels(tunnels: readonly Road[], onSurface: ReadonlySet<string>): Pick<Road, 'line' | 'roadClass'>[] {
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

/** An arch on straight walls. */
function roundPortal(half: number, height: number): PortalShape {
    const springing = height - half;
    const profile = (wall: number, foot: number): ProfilePoint[] => {
        const radius = half + wall;
        const arch = Array.from({ length: ARCH_SEGMENTS + 1 }, (_, i): ProfilePoint => {
            const angle = Math.PI * (1 - i / ARCH_SEGMENTS);
            return [radius * Math.cos(angle), springing + radius * Math.sin(angle)];
        });
        return [[-radius, foot], [-radius, 0], ...arch, [radius, 0], [radius, foot]];
    };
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

/** The portal at the first point of `line`; it stands on the surface of the road or run, `offset` above the terrain at its front. */
function placePortal(line: readonly Point2[], half: number, model: TerrainModel, offset: number): PlacedPortal {
    const at = line[0]!;
    const along = directionInto(line);
    const { outside, centre, highest, lowest } = portalFront(at, along, half, model);
    // raised where a slope across the opening would cover too much of it; the walls go down to the lowest ground
    const ground = Math.max(centre, highest - minHeight(half) * (1 - MIN_OPEN_FRACTION)) + offset;
    return { at, along, outside, ground, foot: lowest - ground - FOUNDATION_M };
}

/** A concrete portal with a dark mouth, both leaning back, that reaches `back` metres into the slope. */
function addPortal(
    { solids, openings }: { solids: SolidBuilder; openings: SolidBuilder },
    placed: PlacedPortal,
    { shape, lean }: PortalFit,
    model: TerrainModel,
    offset: number,
    color: HexColor,
    back: number
): void {
    const { at, along, outside, ground, foot } = placed;
    const { half, height, profile } = shape;
    const mouth = MOUTH_RECESS_M - outside;
    const [rgb, dark] = [hexToRgb(color), hexToRgb(MOUTH_COLOR)];
    /** `inside` metres into the slope, `across` to the side and `up` above the ground. */
    const point = (inside: number, across: number, up: number): Xyz => [
        at.x + along.x * inside - along.z * across,
        ground + up,
        at.z + along.z * inside + along.x * across,
    ];
    /** `inside` at the ground, farther into the slope above it. */
    const leaning = (inside: number, up: number): number => inside + lean * Math.max(up, 0);
    const inner = profile(0, foot);
    const outer = profile(PORTAL_WALL_M, foot);
    const outwards: Xyz = [-along.x, 0, -along.z];
    const inwards: Xyz = [along.x, 0, along.z];
    const centre: ProfilePoint = [0, height / 2];
    for (let i = 0; i + 1 < outer.length; i++) {
        const [a, b, c, d] = [outer[i]!, outer[i + 1]!, inner[i + 1]!, inner[i]!];
        const face = (inside: number, p: ProfilePoint): Xyz => point(inside === back ? back : leaning(inside, p[1]), p[0], p[1]);
        const middle: ProfilePoint = [(a[0] + b[0]) / 2, Math.max((a[1] + b[1]) / 2 - centre[1], 0)];
        const away: Xyz = [-along.z * middle[0], middle[1], along.x * middle[0]];
        const front = -outside;
        addFace(solids, [face(front, a), face(front, b), face(front, c), face(front, d)], outwards, rgb);
        addFace(solids, [face(front, a), face(front, b), face(back, b), face(back, a)], away, rgb);
        addFace(solids, [face(front, d), face(front, c), face(mouth, c), face(mouth, d)], negated(away), rgb);
        if (lean === 0) addFace(solids, [face(mouth, d), face(mouth, c), face(mouth, centre)], outwards, dark);
        addFace(solids, [face(back, a), face(back, b), face(back, centre)], inwards, rgb);
    }
    if (lean > 0) {
        // the terrain rises into a leaning opening: the dark covers it there
        const inOpening = (up: number, share: number): Xyz => {
            const width = Math.min(half, Math.sqrt(Math.max(half ** 2 - Math.max(up - height + half, 0) ** 2, 0)));
            return point(leaning(mouth, up), width * share, up);
        };
        const surfaceAt = ([x, , z]: Xyz): number => terrainHeightAt(model, x, z) + offset;
        /** Where the ground is higher at a side, the dark starts where the opening leaves it, so that no corner lies before the portal. */
        const startOf = (share: number): number => {
            let up = 0;
            while (up < height / 2 && inOpening(up, share)[1] < surfaceAt(inOpening(up, share))) up += OPENING_START_STEP_M;
            return up;
        };
        const at = (step: number, share: number): Xyz => {
            const start = startOf(share);
            const p = inOpening(start + ((height - start) * step) / OPENING_STEPS, share);
            return [p[0], Math.max(p[1], surfaceAt(p) + (step === 0 ? 0 : OPENING_ABOVE_SURFACE_M)), p[2]];
        };
        const shares = Array.from({ length: GROUND_SAMPLES }, (_, i) => (2 * i) / (GROUND_SAMPLES - 1) - 1);
        // down to the feet, where the ground falls to a side
        for (let i = 0; i + 1 < shares.length; i++) {
            const [a, b] = [at(0, shares[i]!), at(0, shares[i + 1]!)];
            addFace(solids, [a, b, [b[0], ground + foot, b[2]], [a[0], ground + foot, a[2]]], outwards, dark);
        }
        for (let step = 0; step < OPENING_STEPS; step++) {
            for (let i = 0; i + 1 < shares.length; i++) {
                const [a, b] = [shares[i]!, shares[i + 1]!];
                addFace(openings, [at(step, a), at(step, b), at(step + 1, b), at(step + 1, a)], [-along.x, 1, -along.z], dark);
            }
        }
    }
    // below the centre the fans above leave a triangle between the feet
    for (const [inside, r, normal, faceColor] of [
        [mouth, half, outwards, dark],
        [back, half + PORTAL_WALL_M, inwards, rgb],
    ] as const) {
        if (inside === mouth && lean > 0) continue;
        const top = inside === back ? back : leaning(inside, centre[1]);
        addFace(solids, [point(inside, -r, foot), point(inside, r, foot), point(top, ...centre)], normal, faceColor);
    }
}

/**
 * A mound over the portal, so that it does not stand on the slope as a block: an arch like the portal with sloping
 * sides that rises into the slope until the terrain is higher. It passes smoothly into the terrain and starts at the
 * front of the portal, so the opening stays free and no wall is needed there.
 */
function addCover(
    cover: SolidBuilder,
    placed: PlacedPortal,
    { shape, lean, rise, back }: PortalFit,
    model: TerrainModel,
    obstacles: readonly Obstacle[]
): void {
    const { at, along, outside, ground } = placed;
    const front = MOUTH_RECESS_M - outside;
    const [rows, sideColumns] = [back + COVER_REACH_M - front, shape.half + COVER_REACH_M].map((length) =>
        Math.ceil(length / COVER_STEP_M)
    );
    const points = Array.from({ length: rows! + 1 }, (_, row) =>
        Array.from({ length: 2 * sideColumns! + 1 }, (_, column) => {
            const [inside, across] = [front + row * COVER_STEP_M, (column - sideColumns!) * COVER_STEP_M];
            const [x, z] = [at.x + along.x * inside - along.z * across, at.z + along.z * inside + along.x * across];
            // free ground to the outer edges; the obstacles follow below
            const room = Math.min(sideColumns! * COVER_STEP_M - Math.abs(across), (rows! - row) * COVER_STEP_M);
            return { inside, across, x, z, room, isTaken: obstacles.some(({ covers }) => covers({ x, z })) };
        })
    );
    const taken = points.flat().filter(({ isTaken }) => isTaken);
    const heights = points.map((line) =>
        line.map(({ inside, across, x, z, room }) => {
            const terrain = terrainHeightAt(model, x, z);
            const crest = rise * (Math.min(inside, back) + outside) - Math.max(inside - back, 0) * COVER_FALL;
            const mound = ground + moundHeight(shape, across) + crest;
            // not over the opening, also where that leans back
            const isAbove = Math.abs(across) < shape.half + PORTAL_WALL_M + COVER_STEP_M;
            const opening = isAbove && lean > 0 ? ground + (inside - front - COVER_BEHIND_OPENING_M) / lean - terrain : Infinity;
            const free = taken.reduce((least, p) => Math.min(least, Math.hypot(p.x - x, p.z - z) - COVER_STEP_M), room);
            const added = Math.min(
                smoothMax(mound, terrain, COVER_BLEND_M) - terrain,
                Math.max(free, 0) * COVER_MAX_FALL,
                (inside - front) * COVER_FRONT_FALL,
                opening
            );
            return { y: added > 0 ? terrain + added : terrain - COVER_EDGE_BELOW_M, isAdded: added > 0 };
        })
    );
    const corner = (row: number, column: number): { position: Xyz; isAdded: boolean } => {
        const [{ x, z }, { y, isAdded }] = [points[row]![column]!, heights[row]![column]!];
        return { position: [x, y, z], isAdded };
    };
    for (let row = 0; row < rows!; row++) {
        for (let column = 0; column < 2 * sideColumns!; column++) {
            const [a, b, c, d] = [corner(row, column), corner(row, column + 1), corner(row + 1, column + 1), corner(row + 1, column)];
            // the diagonals alternate, so that the facets do not form stripes
            const triangles =
                (row + column) % 2 === 0
                    ? [
                          [a, b, c],
                          [a, c, d],
                      ]
                    : [
                          [a, b, d],
                          [b, c, d],
                      ];
            for (const triangle of triangles) {
                if (!triangle.some(({ isAdded }) => isAdded)) continue;
                addFace(
                    cover,
                    triangle.map(({ position }) => position),
                    [0, 1, 0],
                    [0, 0, 0]
                );
            }
        }
    }
}

/** Height of the mound above the road or run in the portal: the arch of the portal down to where its sides fall by `COVER_FALL`. */
function moundHeight({ half, height }: PortalShape, across: number): number {
    const radius = half + PORTAL_WALL_M + COVER_ABOVE_ROOF_M;
    const steepness = Math.hypot(1, COVER_FALL);
    const distance = Math.abs(across);
    const arch =
        distance <= (radius * COVER_FALL) / steepness ? Math.sqrt(radius ** 2 - distance ** 2) : radius * steepness - COVER_FALL * distance;
    return height - half + arch;
}

/** The larger value, rounded off where both differ by less than `blend`. */
const smoothMax = (a: number, b: number, blend: number): number => Math.max(a, b) + Math.max(blend - Math.abs(a - b), 0) ** 2 / (4 * blend);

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
export function addFace(solids: SolidBuilder, corners: readonly Xyz[], normal: Xyz, rgb: Rgb): void {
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
export const pointKey = ({ lon, lat }: GeoPoint): string => `${lon.toFixed(6)},${lat.toFixed(6)}`;

const isInside = ({ x, z }: Point2, { bounds: { min, max } }: TerrainModel): boolean =>
    x >= min.x && x <= max.x && z >= min.z && z <= max.z;

export function lengthOf(points: readonly Point2[]): number {
    let length = 0;
    for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
    return length;
}

export function unit(a: Point2, b: Point2): Point2 {
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
}

/** From the first point towards the first one at least `MOUTH_DIRECTION_M` away. */
function directionInto(line: readonly Point2[]): Point2 {
    const start = line[0]!;
    const ahead = line.find((p) => Math.hypot(p.x - start.x, p.z - start.z) >= MOUTH_DIRECTION_M) ?? line.at(-1)!;
    return unit(start, ahead);
}
