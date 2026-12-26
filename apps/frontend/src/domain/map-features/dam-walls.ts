import { LocalProjection } from '@/domain/geometry/local-projection';
import { distanceToSegment, pointInRing } from '@/domain/geometry/polygon-2d';
import { densify, project, withoutRepeats } from '@/domain/geometry/polyline';
import { SolidBuilder } from '@/domain/geometry/solid-builder';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Dam } from '@/domain/map-data/dam';
import type { Road } from '@/domain/map-data/road';
import type { Bridge } from '@/domain/map-features/bridges';
import { addFace, lengthOf, unit } from '@/domain/map-features/tunnel-structures';
import { type Rgb, hexToRgb, shaded } from '@/domain/shared/color';
import { type ElevationGrid, type GeoPoint, type Vec3, bboxCenter } from '@/domain/shared/geo';
import { gridHash } from '@/domain/shared/hash';
import type { Point2 } from '@/domain/shared/point';
import type { DamStyle, RoadStyle } from '@/domain/style/rendering-style';
import type { FineSamples } from '@/domain/terrain/terrain-mesh';
import { type TerrainModel, naturalElevationAt, terrainHeightAt } from '@/domain/terrain/terrain-model';

/** Fewest straight pieces a wall is drawn in. */
const MIN_PIECES = 4;
/** The footprint and the elevations beside it are read at this distance, finer than the pieces drawn. */
const STEP_M = 4;
const MIN_STEPS = 4;
/** Faces are smoothed over this many steps to both sides. */
const SMOOTHED_STEPS = 9;
/** Edges at more than 75° to the axis of the footprint close its ends; the sides of an arch are not that steep there. */
const MIN_COS_TO_AXIS = Math.cos((75 * Math.PI) / 180);
/** The crown and the ground beside the wall are taken along this middle part, away from the valley sides. */
const MIDDLE = [0.25, 0.75] as const;
/** The elevation data smears the wall over the samples beside it: the ground is taken this many cells away from it. */
const BESIDE_CELLS = 1.6;
/** Samples up to this many cells beside the wall are lowered to that ground. */
const SMEARED_CELLS = 1.25;
/**
 * Below its crown a wall is at most this much thicker than high; broader ones are embankments. In the Alps the mean thickness
 * of concrete dams is up to 1.1 times their visible height, that of rock and earth fills at least 1.3 times.
 */
const MAX_THICKNESS_PER_HEIGHT = 1.2;
/** The ground inside the wall stays this far below its faces. */
const INSIDE_M = 2;
/** The ground may cover the foot of the face up to this height. */
const STICK_OUT_M = 4;
/** An upright face counts as leaning this much. */
const MIN_BATTER = 0.01;
/** Error of the low-poly mesh around a wall. */
const GROUND_ERROR_M = 1;
/** The wall reaches this far below the lowest place where its face meets the ground, so that it does not float. */
const FOUNDATION_M = 12;
/** The face is followed down in steps of this height, at most to this multiple of the height above the ground beside the wall. */
const FACE_STEP_M = 2;
const MAX_FACE_HEIGHTS = 2;
/**
 * The faces are drawn in rows of about this height: a vertex takes the baked light of the ground below it, so on a face in one
 * piece the shadow at its foot would reach up to the crown.
 */
const ROW_M = 20;
/** Walls bending less than an arch of this radius are straight: without help their face looks like one flat plane. */
const STRAIGHT_RADIUS_M = 500;
/** Straight walls get a pillar at every joint: its width, how far it stands out and how far below the crown it ends. */
const PILLAR = { width: 4, depth: 3, belowCrown: 4 } as const;
/** Brightness of the blocks of a straight wall varies by up to this share. */
const BLOCK_SHADES = 0.05;
/** A road runs on the crown if it follows the wall for this part of its length, up to this far beside the footprint. */
const ROAD_SHARE = 0.5;
const ROAD_BESIDE_M = 5;
const ROAD_STEP_M = 5;
/** Steps over which the road leads from the ground up to the crown. */
const RAMP_STEPS = 3;

type Corner = readonly [number, number, number];
/**
 * Dams cut down since the elevation data were surveyed, by OSM element: metres taken off the crown. Beauregard (Valgrisenche):
 * 132 m high, lowered by 52 m from 2011 to 2015.
 */
const CUT_DOWN_M: ReadonlyMap<string, number> = new Map([['way/130854449', 52]]);
const NOWHERE: Point2 = { x: 0, z: 0 };

/** True elevation at a place in local metres. */
type ElevationAt = (x: number, z: number) => number;

/** Cross section of a wall. */
interface DamSection {
    /** On the upright face towards the reservoir. */
    upstream: Point2;
    /** On the edge of the footprint towards the valley. */
    downstream: Point2;
    /** Elevation of the ground beside the wall on both sides. */
    upstreamM: number;
    downstreamM: number;
}

/** A dam wall on the terrain; elevations are true metres. */
export interface DamWall {
    /** The footprint with even sides. */
    ring: readonly Point2[];
    /** From one end to the other. */
    sections: DamSection[];
    /** Elevation of its level crown. */
    crownM: number;
    /** How far the face towards the valley leans, in metres per metre of height. */
    batter: number;
    /** Lowest elevation at which that face meets the ground. */
    footM: number;
}

/**
 * The shape of a dam from its footprint and the elevations around it (FR-FEAT-025): the two long sides of the footprint
 * are the faces, the one with the higher ground beside it that of the reservoir. The crown is level, as high as the
 * highest point of the wall in the elevation data. Undefined for low dams and embankments, whose shape the terrain shows.
 */
export function layDam(
    { id, ring: footprint }: { id: string; ring: readonly Point2[] },
    elevationAt: ElevationAt,
    cellM: number,
    style: DamStyle
): DamWall | undefined {
    const ring = withoutRepeats(footprint);
    if (ring.length < 4) return undefined;
    const [one, other] = longSides(ring);
    const beside = BESIDE_CELLS * cellM;
    const levels = [one, other].map((side, k) => {
        const facing = k === 0 ? other : one;
        return mean(middleOf(resample(side, STEP_M)).map((p) => elevationAway(p, nearestOn(facing, p).point, beside, elevationAt)));
    });
    const [upstream, downstream] = levels[0]! >= levels[1]! ? [one, other] : [other, one];

    const sections = sectionsBetween(upstream, downstream, beside, elevationAt);
    const middle = middleOf(sections);
    const surveyedM = Math.max(
        ...middle.flatMap((s) => densify([s.upstream, s.downstream], cellM / 4).map(({ x, z }) => elevationAt(x, z))),
        ...middle.map((s) => s.upstreamM)
    );
    const crownM = surveyedM - (CUT_DOWN_M.get(id) ?? 0);
    const heightM = crownM - Math.min(...middle.map((s) => s.downstreamM));
    const thickness = mean(middle.map(thicknessOf));
    if (heightM < style.minHeight || thickness > MAX_THICKNESS_PER_HEIGHT * heightM) return undefined;
    const batter =
        mean(middle.map((s) => Math.max(thicknessOf(s) - style.crownWidth, 0))) /
        mean(middle.map((s) => Math.max(crownM - s.downstreamM, 1)));
    const outline = [...sections.map((s) => s.upstream), ...sections.map((s) => s.downstream).reverse()];
    const footM = lowestFoot(sections, crownM, batter, style.crownWidth, SMEARED_CELLS * cellM, elevationAt);
    return { ring: outline, sections, crownM, batter, footM };
}

/**
 * Lowest elevation at which the face towards the valley meets the ground. In a gorge that is well below the ground beside the
 * footprint, as the face leans out over ground that falls further.
 */
function lowestFoot(
    sections: readonly DamSection[],
    crownM: number,
    batter: number,
    crownWidth: number,
    smeared: number,
    elevationAt: ElevationAt
): number {
    const besideM = Math.min(...sections.flatMap(({ upstreamM, downstreamM }) => [upstreamM, downstreamM]));
    const lowestM = crownM - MAX_FACE_HEIGHTS * (crownM - besideM);
    const feet = sections.map((section) => {
        const { upstream, downstream, downstreamM } = section;
        const across = unit(upstream, downstream);
        const cleared = thicknessOf(section) + smeared;
        for (let y = crownM; y > lowestM; y -= FACE_STEP_M) {
            const width = crownWidth + batter * (crownM - y);
            const surveyedM = elevationAt(upstream.x + across.x * width, upstream.z + across.z * width);
            // the surveyed wall is cleared away there
            const groundM = width < cleared ? Math.min(surveyedM, downstreamM) : surveyedM;
            if (groundM >= y) return y;
        }
        return lowestM;
    });
    return Math.min(besideM, ...feet);
}

/** Whether the middle part of a wall hardly bends. */
function isStraight(drawn: readonly DamSection[]): boolean {
    const line = middleOf(drawn.map((s) => s.upstream));
    if (line.length < 3) return true;
    const pieces = line.slice(1).map((b, i) => unit(line[i]!, b));
    // bends to both sides add up: a wall in the shape of an S is not straight
    const turn = pieces.slice(1).reduce((sum, b, i) => sum + Math.acos(Math.min(pieces[i]!.x * b.x + pieces[i]!.z * b.z, 1)), 0);
    return lengthOf(line) > STRAIGHT_RADIUS_M * turn;
}

/** Only the sections between the straight pieces of the wall, evenly spread, with both ends. */
export function inPieces(sections: readonly DamSection[], pieceM: number): DamSection[] {
    const steps = sections.length - 1;
    const pieces = Math.min(Math.max(Math.round(lengthOf(sections.map((s) => s.upstream)) / pieceM), MIN_PIECES), steps);
    return Array.from({ length: pieces + 1 }, (_, i) => sections[Math.round((i * steps) / pieces)]!);
}

/**
 * Cross sections at right angles to the reservoir side. Small towers, stairs and corners in the footprint are smoothed
 * out, so that the faces of the wall stay even.
 */
function sectionsBetween(
    upstreamSide: readonly Point2[],
    downstreamSide: readonly Point2[],
    beside: number,
    elevationAt: ElevationAt
): DamSection[] {
    const upstream = smoothed(resample(upstreamSide, STEP_M));
    let reached = 0;
    const feet = upstream.map((p) => {
        // sections do not cross: the foot of the next one lies further along
        const nearest = nearestOn(downstreamSide, p, reached);
        reached = nearest.along;
        return nearest.point;
    });
    const across = smoothed(feet.map(({ x, z }, i) => ({ x: x - upstream[i]!.x, z: z - upstream[i]!.z })));
    const downstream = upstream.map(({ x, z }, i) => ({ x: x + across[i]!.x, z: z + across[i]!.z }));
    // as points, to smooth them in the same way
    const levels = smoothed(
        upstream.map((p, i) => ({
            x: elevationAway(p, downstream[i]!, beside, elevationAt),
            z: elevationAway(downstream[i]!, p, beside, elevationAt),
        }))
    );
    return upstream.map((p, i) => ({ upstream: p, downstream: downstream[i]!, upstreamM: levels[i]!.x, downstreamM: levels[i]!.z }));
}

/** Every point as the mean of those around it, fewer towards the ends, which stay. */
function smoothed(points: readonly Point2[]): Point2[] {
    return points.map((_, i) => {
        const reach = Math.min(SMOOTHED_STEPS, i, points.length - 1 - i);
        const around = points.slice(i - reach, i + reach + 1);
        return { x: mean(around.map((p) => p.x)), z: mean(around.map((p) => p.z)) };
    });
}

/** The dams to draw on a terrain. */
export function layDams(dams: readonly Dam[], model: TerrainModel, style: DamStyle): DamWall[] {
    if (dams.length === 0) return [];
    const projection = new LocalProjection(model.origin);
    const { min, max } = model.bounds;
    const cellM = Math.max((max.x - min.x) / Math.max(model.width - 1, 1), (max.z - min.z) / Math.max(model.height - 1, 1));
    return dams.flatMap(
        ({ id, ring }) => layDam({ id, ring: project(ring, projection) }, (x, z) => naturalElevationAt(model, x, z), cellM, style) ?? []
    );
}

/**
 * Dam walls as closed bodies: upright towards the reservoir, a level crown and a face towards the valley. That leans the
 * same way all along, so that it is an even surface, and ends where it meets the ground.
 */
export function buildDamWalls(dams: readonly Dam[], model: TerrainModel, style: DamStyle): SolidMesh {
    const builder = new SolidBuilder();
    const rgb = hexToRgb(style.color);
    for (const { sections, crownM, batter, footM } of layDams(dams, model, style)) {
        const drawn = inPieces(sections, style.pieceLength);
        const across = squareAcross(drawn);
        const bottomM = footM - FOUNDATION_M;
        const rows = Math.max(Math.round((crownM - bottomM) / ROW_M), 1);
        const levels = Array.from({ length: rows + 1 }, (_, k) => bottomM + ((crownM - bottomM) * k) / rows);
        const widthAt = (y: number): number => style.crownWidth + batter * (crownM - y);
        /** The point of section `i` at the elevation `y`, `width` metres from the reservoir side and `aside` along the wall. */
        const corner = (i: number, width: number, y: number, along: Point2 = NOWHERE, aside = 0): Corner => [
            drawn[i]!.upstream.x + across[i]!.x * width + along.x * aside,
            y * model.verticalExaggeration,
            drawn[i]!.upstream.z + across[i]!.z * width + along.z * aside,
        ];
        const isPlain = !isStraight(drawn);
        builder.startObject();
        for (let i = 1; i < drawn.length; i++) {
            const { x, z } = across[i]!;
            const face = (width: (y: number) => number, low: number, high: number, normal: Corner, color: Rgb): void =>
                addFace(
                    builder,
                    [
                        corner(i - 1, width(low), low),
                        corner(i, width(low), low),
                        corner(i, width(high), high),
                        corner(i - 1, width(high), high),
                    ],
                    normal,
                    color
                );
            for (let k = 0; k < rows; k++) {
                const [low, high] = [levels[k]!, levels[k + 1]!];
                const shade = isPlain ? rgb : shaded(rgb, 1 + BLOCK_SHADES * (2 * gridHash(i, k, 0) - 1));
                face(() => 0, low, high, [-x, 0, -z], rgb);
                face(widthAt, low, high, [x, 0, z], shade);
            }
            const ends = [
                corner(i - 1, 0, crownM),
                corner(i, 0, crownM),
                corner(i, style.crownWidth, crownM),
                corner(i - 1, style.crownWidth, crownM),
            ];
            addFace(builder, ends, [0, 1, 0], rgb);
        }
        const last = drawn.length - 1;
        for (const [i, next] of [
            [0, 1],
            [last, last - 1],
        ] as const) {
            const out = unit(drawn[next]!.upstream, drawn[i]!.upstream);
            for (let k = 0; k < rows; k++) {
                const [low, high] = [levels[k]!, levels[k + 1]!];
                const side = [corner(i, 0, low), corner(i, widthAt(low), low), corner(i, widthAt(high), high), corner(i, 0, high)];
                addFace(builder, side, [out.x, 0, out.z], rgb);
            }
        }
        if (isPlain) continue;
        const top = crownM - PILLAR.belowCrown;
        const heights = [...levels.filter((y) => y < top), top];
        for (let i = 1; i < last; i++) {
            const along = unit(drawn[i - 1]!.upstream, drawn[i + 1]!.upstream);
            const { x, z } = across[i]!;
            const at = (y: number, depth: number, side: number): Corner =>
                corner(i, widthAt(y) + depth, y, along, (side * PILLAR.width) / 2);
            for (let k = 1; k < heights.length; k++) {
                const [low, high] = [heights[k - 1]!, heights[k]!];
                const front = [at(low, PILLAR.depth, -1), at(low, PILLAR.depth, 1), at(high, PILLAR.depth, 1), at(high, PILLAR.depth, -1)];
                addFace(builder, front, [x, 0, z], rgb);
                for (const side of [-1, 1]) {
                    const flank = [at(low, 0, side), at(low, PILLAR.depth, side), at(high, PILLAR.depth, side), at(high, 0, side)];
                    addFace(builder, flank, [along.x * side, 0, along.z * side], rgb);
                }
            }
            addFace(builder, [at(top, 0, -1), at(top, 0, 1), at(top, PILLAR.depth, 1), at(top, PILLAR.depth, -1)], [0, 1, 0], rgb);
        }
    }
    return builder.build();
}

/**
 * For every section, the way from the reservoir side across the wall per metre of its width. Mitred between the pieces, so
 * that each piece is equally thick all along and its faces are flat.
 */
export function squareAcross(sections: readonly DamSection[]): Point2[] {
    const pieces = sections.slice(1).map((b, i) => unit(sections[i]!.upstream, b.upstream));
    // the same side for the whole wall: at its ends the thickness goes down to nothing and does not tell
    const side = Math.sign(
        pieces.reduce((sum, along, i) => {
            const { upstream: u, downstream: d } = sections[i]!;
            return sum + (d.x - u.x) * -along.z + (d.z - u.z) * along.x;
        }, 0)
    );
    const normals = pieces.map(({ x, z }) => ({ x: -z * side, z: x * side }));
    return sections.map((_, i) => {
        const [m, n] = [normals[Math.max(i - 1, 0)]!, normals[Math.min(i, normals.length - 1)]!];
        const scale = 1 + m.x * n.x + m.z * n.z;
        return { x: (m.x + n.x) / scale, z: (m.z + n.z) / scale };
    });
}

/**
 * Lowers the ground under the dams to that beside them, so that the wall smeared over the terrain samples does not stick
 * out of the one drawn. `undefined` if there is nothing to lower.
 */
export function clearDamGround(
    grid: ElevationGrid,
    dams: readonly Dam[],
    style: DamStyle
): { grid: ElevationGrid; depths: Float32Array; fine: FineSamples } | undefined {
    const { bbox, width, height } = grid;
    if (dams.length === 0 || width < 2 || height < 2) return undefined;
    const projection = new LocalProjection(bboxCenter(bbox));
    const corner = projection.toLocal({ lon: bbox.maxLon, lat: bbox.minLat }, 0);
    const [cellX, cellZ] = [(2 * corner.x) / width, (2 * corner.z) / height];
    const cellM = Math.max(cellX, cellZ);
    // the samples lie in the middle of their cells
    const colOf = (x: number): number => (x + corner.x) / cellX - 0.5;
    const rowOf = (z: number): number => (z + corner.z) / cellZ - 0.5;
    const elevationAt = bilinear(grid, colOf, rowOf);

    const values = grid.values.slice();
    const mask = new Uint8Array(values.length);
    let any = false;
    for (const { id, ring } of dams) {
        const wall = layDam({ id, ring: project(ring, projection) }, elevationAt, cellM, style);
        if (!wall) continue;
        any = true;
        const smeared = SMEARED_CELLS * cellM;
        const reach = smeared + cellM;
        const xs = wall.ring.map((p) => p.x);
        const zs = wall.ring.map((p) => p.z);
        const lastCol = Math.min(width - 1, Math.floor(colOf(Math.max(...xs) + reach)));
        const lastRow = Math.min(height - 1, Math.floor(rowOf(Math.max(...zs) + reach)));
        for (let row = Math.max(0, Math.ceil(rowOf(Math.min(...zs) - reach))); row <= lastRow; row++) {
            for (let col = Math.max(0, Math.ceil(colOf(Math.min(...xs) - reach))); col <= lastCol; col++) {
                const p = { x: (col + 0.5) * cellX - corner.x, z: (row + 0.5) * cellZ - corner.z };
                const sample = row * width + col;
                const ground = groundUnderDam(p, wall, cellM, smeared, style);
                mask[sample] = 1;
                if (ground !== undefined && ground < values[sample]!) values[sample] = ground;
            }
        }
    }
    if (!any) return undefined;
    const depths = grid.values.map((value, i) => value - values[i]!);
    return {
        grid: { ...grid, values, minElevation: lowest(values), maxElevation: highest(values) },
        depths,
        fine: { mask, errorM: GROUND_ERROR_M },
    };
}

/** Elevation the ground is lowered to at `p`; undefined where the wall does not reach. */
function groundUnderDam(p: Point2, wall: DamWall, cellM: number, smeared: number, style: DamStyle): number | undefined {
    const { sections, crownM, batter, ring } = wall;
    const toUpstream = nearestOn(
        sections.map((s) => s.upstream),
        p
    );
    const toDownstream = nearestOn(
        sections.map((s) => s.downstream),
        p
    );
    const isInside = pointInRing(p, ring);
    const nearest = toUpstream.distance < toDownstream.distance ? toUpstream : toDownstream;
    // beyond the ends lies the valley side
    if (!isInside && (nearest.distance > smeared || nearest.isEnd)) return undefined;
    const { upstreamM, downstreamM } = sections[nearest.index]!;
    if (!isInside) return nearest === toUpstream ? upstreamM : downstreamM;
    // the reservoir reaches up to the wall, so its ground goes on a little inside: below the faces, and not so high that the
    // terrain, which falls to the next sample at the foot of the wall, sticks out of the face there
    const inside = toUpstream.distance;
    const faceM = crownM - INSIDE_M - Math.max(inside - style.crownWidth, 0) / Math.max(batter, MIN_BATTER);
    const foot = style.crownWidth + batter * Math.max(crownM - downstreamM, 0);
    const beyondFoot = 1 - (foot - inside) / cellM;
    const highestM = beyondFoot > 0 ? Math.min(faceM, downstreamM + STICK_OUT_M / beyondFoot) : faceM;
    return Math.max(Math.min(upstreamM, highestM), Math.min(upstreamM, downstreamM));
}

/**
 * Leads the roads running along a dam over its crown, like bridges; the parts beside it stay roads on the terrain. Roads
 * only touching the footprint, e.g. to a door at the foot of the wall, are left as they are.
 */
export function layRoadsOnDams(
    roads: readonly Road[],
    walls: readonly DamWall[],
    model: TerrainModel,
    style: RoadStyle
): { bridges: Bridge[]; roads: Road[] } {
    if (walls.length === 0) return { bridges: [], roads: [...roads] };
    const projection = new LocalProjection(model.origin);
    const bridges: Bridge[] = [];
    let left = [...roads];
    for (const wall of walls) {
        const crown = wall.crownM * model.verticalExaggeration + style.offset;
        const minLength = ROAD_SHARE * lengthOf(wall.sections.map((s) => s.upstream));
        left = left.flatMap((road) => {
            const { points, line } = withSteps(road.line, projection);
            const isOn = points.map((p) => isOnWall(p, wall.ring));
            const first = isOn.indexOf(true);
            const last = isOn.lastIndexOf(true);
            if (first < 0 || lengthOf(points.slice(first, last + 1)) < minLength) return [road];
            const [from, to] = [Math.max(first - RAMP_STEPS, 0), Math.min(last + RAMP_STEPS, points.length - 1)];
            const [start, end] = [from, to].map((i) => terrainHeightAt(model, points[i]!.x, points[i]!.z) + style.offset) as [
                number,
                number,
            ];
            const way = points.slice(from, to + 1).map(({ x, z }, k): Vec3 => {
                const i = from + k;
                const y =
                    i < first
                        ? start + ((crown - start) * k) / (first - from)
                        : i > last
                          ? end + ((crown - end) * (to - i)) / (to - last)
                          : crown;
                return { x, y, z };
            });
            bridges.push({ points: way, tilts: way.map(() => 0), width: style.widths[road.roadClass] });
            return [line.slice(0, from + 1), line.slice(to)].filter((part) => part.length > 1).map((part) => ({ ...road, line: part }));
        });
    }
    return { bridges, roads: left };
}

const isOnWall = (p: Point2, ring: readonly Point2[]): boolean =>
    pointInRing(p, ring) || ring.some((a, i) => distanceToSegment(p, a, ring[(i + 1) % ring.length]!) <= ROAD_BESIDE_M);

/** The line with additional points every few metres, in local and in geographic coordinates. */
function withSteps(line: readonly GeoPoint[], projection: LocalProjection): { points: Point2[]; line: GeoPoint[] } {
    const corners = project(line, projection);
    const steps = line.slice(0, 1);
    for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!];
        const count = Math.max(Math.ceil(lengthOf(corners.slice(i - 1, i + 1)) / ROAD_STEP_M), 1);
        for (let k = 1; k <= count; k++) {
            steps.push({ lon: a.lon + ((b.lon - a.lon) * k) / count, lat: a.lat + ((b.lat - a.lat) * k) / count });
        }
    }
    return { points: project(steps, projection), line: steps };
}

/** The two sides of a footprint between its corners farthest apart, both from the same end to the other, without the short edges across its ends. */
function longSides(ring: readonly Point2[]): [Point2[], Point2[]] {
    let [from, to, longest] = [0, 1, -1];
    for (let i = 0; i < ring.length; i++) {
        for (let k = i + 1; k < ring.length; k++) {
            const length = Math.hypot(ring[i]!.x - ring[k]!.x, ring[i]!.z - ring[k]!.z);
            if (length > longest) [from, to, longest] = [i, k, length];
        }
    }
    const axis = unit(ring[from]!, ring[to]!);
    const isAcross = (a: Point2, b: Point2): boolean => {
        const along = unit(a, b);
        return along.x * axis.x + along.z * axis.z < MIN_COS_TO_AXIS;
    };
    const withoutEnds = (side: Point2[]): Point2[] => {
        let [first, last] = [0, side.length - 1];
        while (last - first > 1 && isAcross(side[first]!, side[first + 1]!)) first++;
        while (last - first > 1 && isAcross(side[last - 1]!, side[last]!)) last--;
        return side.slice(first, last + 1);
    };
    return [withoutEnds(ring.slice(from, to + 1)), withoutEnds([...ring.slice(to), ...ring.slice(0, from + 1)].reverse())];
}

/** Points in equal distances of about `step` along the line, with its ends. */
function resample(line: readonly Point2[], step: number): Point2[] {
    const total = lengthOf(line);
    const count = Math.max(Math.round(total / step), MIN_STEPS);
    const result: Point2[] = [line[0]!];
    let [i, before] = [1, 0];
    for (let k = 1; k < count; k++) {
        const target = (total * k) / count;
        let length = lengthOf([line[i - 1]!, line[i]!]);
        while (before + length < target && i < line.length - 1) {
            before += length;
            i++;
            length = lengthOf([line[i - 1]!, line[i]!]);
        }
        const [a, b] = [line[i - 1]!, line[i]!];
        const t = length > 0 ? (target - before) / length : 0;
        result.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
    return [...result, line.at(-1)!];
}

interface NearestPoint {
    point: Point2;
    distance: number;
    /** Distance along the line. */
    along: number;
    /** The closer end of the segment it lies on. */
    index: number;
    /** Whether it is an end of the line. */
    isEnd: boolean;
}

/** The point of the line closest to `p`, not before the distance `from` along the line. */
function nearestOn(line: readonly Point2[], p: Point2, from = 0): NearestPoint {
    let best: NearestPoint | undefined;
    let before = 0;
    for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1]!, line[i]!];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const length = Math.hypot(dx, dz);
        if (length === 0) continue;
        const start = Math.max((from - before) / length, 0);
        if (start <= 1) {
            const t = Math.min(Math.max(((p.x - a.x) * dx + (p.z - a.z) * dz) / length ** 2, start), 1);
            const point = { x: a.x + dx * t, z: a.z + dz * t };
            const distance = Math.hypot(p.x - point.x, p.z - point.z);
            if (!best || distance < best.distance) {
                const isEnd = (i === 1 && t === 0) || (i === line.length - 1 && t === 1);
                best = { point, distance, along: before + t * length, index: t < 0.5 ? i - 1 : i, isEnd };
            }
        }
        before += length;
    }
    return best ?? { point: line.at(-1)!, distance: lengthOf([p, line.at(-1)!]), along: before, index: line.length - 1, isEnd: true };
}

/** Elevation `distance` beyond `p`, seen from `across` on the other side of the wall. */
function elevationAway(p: Point2, across: Point2, distance: number, elevationAt: ElevationAt): number {
    const away = unit(across, p);
    return elevationAt(p.x + away.x * distance, p.z + away.z * distance);
}

function bilinear({ values, width, height }: ElevationGrid, colOf: (x: number) => number, rowOf: (z: number) => number): ElevationAt {
    return (x, z) => {
        const col = Math.min(Math.max(colOf(x), 0), width - 1);
        const row = Math.min(Math.max(rowOf(z), 0), height - 1);
        const [col0, row0] = [Math.min(Math.floor(col), width - 2), Math.min(Math.floor(row), height - 2)];
        const [tx, tz] = [col - col0, row - row0];
        const at = (r: number, c: number): number => values[r * width + c]!;
        const north = at(row0, col0) * (1 - tx) + at(row0, col0 + 1) * tx;
        const south = at(row0 + 1, col0) * (1 - tx) + at(row0 + 1, col0 + 1) * tx;
        return north * (1 - tz) + south * tz;
    };
}

const thicknessOf = ({ upstream, downstream }: DamSection): number => lengthOf([upstream, downstream]);
/** The part of a wall away from the valley sides. */
export const middleOf = <T>(items: readonly T[]): T[] =>
    items.slice(Math.floor(items.length * MIDDLE[0]), Math.ceil(items.length * MIDDLE[1]));
const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const lowest = (values: Float32Array): number => values.reduce((a, b) => Math.min(a, b), Infinity);
const highest = (values: Float32Array): number => values.reduce((a, b) => Math.max(a, b), -Infinity);
