import { LocalProjection } from '@/domain/geometry/local-projection';
import { type Region, distanceToSegment, pointInRegion } from '@/domain/geometry/polygon-2d';
import { densify, project } from '@/domain/geometry/polyline';
import type { DifficultyEstimate, SkiFeature, SkiRun } from '@/domain/map-data/ski-feature';
import type { Point2 } from '@/domain/shared/point';
import { groupRings } from '@/domain/terrain/draped-surface';
import { type TerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';
import { groupKey, groupRuns } from './ski-targets';

/**
 * Gradient limits (rise over run) of the steepest sustained part of a run: up to `easy` blue, up to `intermediate` red,
 * above black.
 */
export interface GradientLimits {
    easy: number;
    intermediate: number;
}

/**
 * Lines are measured along the line, as the Austrian and German piste standards do (ÖNORM S 4611, DIN 32912: blue up
 * to 25 %, red up to 40 %). On 1 829 mapped pieces in eight Alpine ski areas these limits put 68 % of the blue, 34 % of
 * the red and 74 % of the black pieces in their class; 3 % of the blue ones come out black, 16 % of the black ones blue.
 */
export const LINE_GRADIENT_LIMITS: GradientLimits = { easy: 0.25, intermediate: 0.4 };

/**
 * Areas have no direction and are measured in the fall line of the terrain, which is steeper than the way a run takes
 * across it; the limits are higher accordingly (calibrated on 901 mapped areas: 65 % / 41 % / 66 % in their class).
 */
export const AREA_GRADIENT_LIMITS: GradientLimits = { easy: 0.35, intermediate: 0.47 };

/** A centre line gives its difficulty to an area only if this much of it lies inside the area. */
const MIN_INSIDE_M = 30;
/** A line run takes the difficulty of an area only if this share of its length lies inside it. */
const MIN_INSIDE_SHARE = 0.5;
/** An end of a run joins another run this close to it. */
const JOIN_M = 25;
/** Distance between the points where a line is measured. */
const SAMPLE_M = 10;
/** Length over which the gradient along a line is measured, to smooth out the noise of the terrain. */
const WINDOW_M = 30;
/** Distance between the points where an area is measured, as a lattice. */
const AREA_SAMPLE_M = 10;
/** Half the distance over which the fall-line gradient at a point is measured. */
const GRADIENT_HALF_SPAN_M = 15;
/** The steepest part of a run that counts: at least this long (lines) … */
const SUSTAINED_M = 50;
/** … or this large (areas). */
const SUSTAINED_M2 = 2500;

/**
 * Downhill runs without `piste:difficulty` get an estimated one (Q11), in this order:
 * 1. `area`: an area takes the difficulty of the centre lines running through it (the longest share inside wins);
 *    a line lying mostly inside an area takes the area's difficulty.
 * 2. `run`: a piece of a run (same number or name, see `groupRuns`) takes the difficulty of its other pieces.
 * 3. `gradient`: the steepest sustained gradient along the line (`LINE_GRADIENT_LIMITS`) or of the terrain inside the
 *    area (`AREA_GRADIENT_LIMITS`).
 * The gradient gives only `easy`, `intermediate` or `advanced`, never freeride. Runs with a difficulty and other uses
 * are kept as they are, tunnels get no gradient estimate; an estimate is marked in `difficultyEstimate`.
 */
export function withEstimatedDifficulties(features: readonly SkiFeature[], model: TerrainModel): SkiFeature[] {
    const runs = features.filter((feature): feature is SkiRun => feature.kind === 'run' && feature.uses.includes('downhill'));
    if (!runs.some((run) => run.difficulty === undefined)) return [...features];

    const projection = new LocalProjection(model.origin);
    const shapes = new Map<SkiRun, Point2[][]>(runs.map((run) => [run, run.lines.map((line) => project(line, projection))]));
    const regions = new Map<SkiRun, Region[]>(runs.filter((run) => run.isArea).map((run) => [run, groupRings(shapes.get(run)!)]));
    const estimates = new Map<SkiRun, { difficulty: string; source: DifficultyEstimate }>();

    // 1. areas and centre lines
    const knownLines = runs.filter((run) => !run.isArea && run.difficulty !== undefined);
    const knownAreas = runs.filter((run) => run.isArea && run.difficulty !== undefined);
    // only runs whose bounding boxes overlap can lie inside each other
    const boxes = new Map<SkiRun, Box>(runs.map((run) => [run, boxOf(shapes.get(run)!)]));
    const near = (run: SkiRun, others: readonly SkiRun[]): SkiRun[] =>
        others.filter((other) => overlap(boxes.get(run)!, boxes.get(other)!));
    for (const run of runs) {
        if (run.difficulty !== undefined) continue;
        const difficulty = run.isArea
            ? longestInside(regions.get(run)!, near(run, knownLines), shapes, MIN_INSIDE_M)
            : insideAreas(shapes.get(run)!, near(run, knownAreas), regions);
        if (difficulty !== undefined) estimates.set(run, { difficulty, source: 'area' });
    }

    // 2. other pieces of the same run: only runs sharing the number or name of a piece without difficulty can join it
    const lineRuns = runs.filter((run) => !run.isArea);
    const openKeys = new Set(lineRuns.filter((run) => run.difficulty === undefined && !estimates.has(run)).map(groupKey));
    const candidates = lineRuns.filter((run) => openKeys.has(groupKey(run)) && !groupKey(run).startsWith('unnamed:'));
    const groups = groupRuns(
        candidates,
        candidates.map((run) => shapes.get(run)!)
    );
    for (const members of groups) {
        const pieces = members.map((member) => candidates[member]!);
        const lengths = new Map<string, number>();
        for (const piece of pieces) {
            if (piece.difficulty === undefined) continue;
            lengths.set(piece.difficulty, (lengths.get(piece.difficulty) ?? 0) + linesLength(shapes.get(piece)!));
        }
        const difficulty = longest(lengths);
        if (difficulty === undefined) continue;
        for (const piece of pieces) {
            if (piece.difficulty === undefined && !estimates.has(piece)) estimates.set(piece, { difficulty, source: 'run' });
        }
    }

    // 3. neighbours: a piece between runs of one difficulty, e.g. a short link
    for (const run of lineRuns) {
        if (run.difficulty !== undefined || estimates.has(run)) continue;
        const joinBox = grow(boxes.get(run)!, JOIN_M);
        const nearby = knownLines.filter((other) => overlap(joinBox, boxes.get(other)!));
        const difficulty = between(shapes.get(run)!, nearby, shapes);
        if (difficulty !== undefined) estimates.set(run, { difficulty, source: 'neighbours' });
    }

    // 4. gradient
    for (const run of runs) {
        if (run.difficulty !== undefined || estimates.has(run) || run.tunnel) continue;
        const gradient = run.isArea ? areaGradient(regions.get(run)!, model) : lineGradient(shapes.get(run)!, model);
        if (gradient === undefined) continue;
        const limits = run.isArea ? AREA_GRADIENT_LIMITS : LINE_GRADIENT_LIMITS;
        estimates.set(run, { difficulty: difficultyOfGradient(gradient, limits), source: 'gradient' });
    }

    return features.map((feature) => {
        const estimate = feature.kind === 'run' ? estimates.get(feature) : undefined;
        return estimate ? { ...feature, difficulty: estimate.difficulty, difficultyEstimate: estimate.source } : feature;
    });
}

/** The difficulty of a gradient (rise over run) within `limits`. */
export function difficultyOfGradient(gradient: number, limits: GradientLimits): string {
    if (gradient <= limits.easy) return 'easy';
    if (gradient <= limits.intermediate) return 'intermediate';
    return 'advanced';
}

/**
 * The steepest gradient along the lines (over `WINDOW_M`) held over at least `SUSTAINED_M` of them, or over all of
 * them if shorter; `undefined` for lines without length.
 */
export function lineGradient(lines: readonly (readonly Point2[])[], model: TerrainModel): number | undefined {
    const samples: { gradient: number; weight: number }[] = [];
    const steps = Math.max(Math.round(WINDOW_M / SAMPLE_M), 1);
    for (const line of lines) {
        const points = resample(line, SAMPLE_M);
        if (points.length < 2) continue;
        const heights = points.map((p) => trueHeightAt(model, p.x, p.z));
        const along = [0];
        for (let i = 1; i < points.length; i++)
            along.push(along[i - 1]! + Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z));
        for (let i = 0; i < points.length - 1; i++) {
            const j = Math.min(i + steps, points.length - 1);
            const run = along[j]! - along[i]!;
            if (run > 0) samples.push({ gradient: Math.abs(heights[j]! - heights[i]!) / run, weight: along[i + 1]! - along[i]! });
        }
    }
    return sustained(samples, SUSTAINED_M);
}

/**
 * The steepest terrain gradient held over at least `SUSTAINED_M2` of the area, or over all of it if smaller, measured
 * on a lattice; `undefined` if no lattice point lies inside (a sliver).
 */
export function areaGradient(regions: readonly Region[], model: TerrainModel): number | undefined {
    const samples: { gradient: number; weight: number }[] = [];
    const cell = AREA_SAMPLE_M * AREA_SAMPLE_M;
    for (const region of regions) {
        for (let x = Math.ceil(region.min.x / AREA_SAMPLE_M) * AREA_SAMPLE_M; x <= region.max.x; x += AREA_SAMPLE_M) {
            for (let z = Math.ceil(region.min.z / AREA_SAMPLE_M) * AREA_SAMPLE_M; z <= region.max.z; z += AREA_SAMPLE_M) {
                if (pointInRegion({ x, z }, region)) samples.push({ gradient: terrainGradient(model, x, z), weight: cell });
            }
        }
    }
    return sustained(samples, SUSTAINED_M2);
}

/** Gradient of the terrain at (x, z) in the fall line, by central differences on the true (unexaggerated) heights. */
function terrainGradient(model: TerrainModel, x: number, z: number): number {
    const d = GRADIENT_HALF_SPAN_M;
    const h = (px: number, pz: number): number => trueHeightAt(model, px, pz);
    const gx = (h(x + d, z) - h(x - d, z)) / (2 * d);
    const gz = (h(x, z + d) - h(x, z - d)) / (2 * d);
    return Math.hypot(gx, gz);
}

function trueHeightAt(model: TerrainModel, x: number, z: number): number {
    return terrainHeightAt(model, x, z) / model.verticalExaggeration;
}

/** Points every `spacingM` along the line, and its last point. */
function resample(line: readonly Point2[], spacingM: number): Point2[] {
    const points: Point2[] = [];
    let carry = 0;
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!;
        const b = line[i]!;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        for (let t = carry; t < length; t += spacingM)
            points.push({ x: a.x + ((b.x - a.x) * t) / length, z: a.z + ((b.z - a.z) * t) / length });
        carry = length > 0 ? (carry - length) % spacingM : carry;
        if (carry < 0) carry += spacingM;
    }
    const last = line.at(-1);
    if (last) points.push(last);
    return points;
}

/** The highest value that, with all steeper ones, weighs at least `minWeight` (or all samples, if they weigh less). */
function sustained(samples: { gradient: number; weight: number }[], minWeight: number): number | undefined {
    if (samples.length === 0) return undefined;
    samples.sort((a, b) => b.gradient - a.gradient);
    let weight = 0;
    for (const sample of samples) {
        weight += sample.weight;
        if (weight >= minWeight) return sample.gradient;
    }
    return samples.at(-1)!.gradient;
}

/**
 * The difficulty of the known lines that both ends of the lines join (within `JOIN_M`), if they all have the same one;
 * `undefined` if an end joins none.
 */
function between(
    lines: readonly (readonly Point2[])[],
    known: readonly SkiRun[],
    shapes: ReadonlyMap<SkiRun, Point2[][]>
): string | undefined {
    const ends = lines.flatMap((line) => (line.length >= 2 ? [line[0]!, line.at(-1)!] : []));
    if (ends.length === 0) return undefined;
    const difficulties = new Set<string>();
    for (const end of ends) {
        const joined = known.filter((run) => shapes.get(run)!.some((other) => distanceToLine(end, other) <= JOIN_M));
        if (joined.length === 0) return undefined;
        for (const run of joined) difficulties.add(run.difficulty!);
    }
    return difficulties.size === 1 ? [...difficulties][0] : undefined;
}

function distanceToLine(p: Point2, line: readonly Point2[]): number {
    let best = Infinity;
    for (let i = 1; i < line.length; i++) best = Math.min(best, distanceToSegment(p, line[i - 1]!, line[i]!));
    return best;
}

/** The difficulty of the known lines with the longest length inside the regions, if at least `minM`. */
function longestInside(
    regions: readonly Region[],
    lines: readonly SkiRun[],
    shapes: ReadonlyMap<SkiRun, Point2[][]>,
    minM: number
): string | undefined {
    const lengths = new Map<string, number>();
    for (const line of lines) {
        const inside = lengthInside(shapes.get(line)!, regions);
        if (inside > 0) lengths.set(line.difficulty!, (lengths.get(line.difficulty!) ?? 0) + inside);
    }
    const difficulty = longest(lengths);
    return difficulty !== undefined && lengths.get(difficulty)! >= minM ? difficulty : undefined;
}

/** The difficulty of the known area holding the longest part of the lines, if that is most of them. */
function insideAreas(
    lines: readonly (readonly Point2[])[],
    areas: readonly SkiRun[],
    regions: ReadonlyMap<SkiRun, Region[]>
): string | undefined {
    const total = linesLength(lines);
    let best: { difficulty: string; inside: number } | undefined;
    for (const area of areas) {
        const inside = lengthInside(lines, regions.get(area)!);
        if (inside > (best?.inside ?? 0)) best = { difficulty: area.difficulty!, inside };
    }
    return best && total > 0 && best.inside >= MIN_INSIDE_SHARE * total ? best.difficulty : undefined;
}

/** Length of the lines inside the regions, by the midpoints of short steps. */
function lengthInside(lines: readonly (readonly Point2[])[], regions: readonly Region[]): number {
    let inside = 0;
    for (const line of lines) {
        const points = densify(line, SAMPLE_M);
        for (let i = 1; i < points.length; i++) {
            const a = points[i - 1]!;
            const b = points[i]!;
            const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
            if (regions.some((region) => pointInRegion(mid, region))) inside += Math.hypot(b.x - a.x, b.z - a.z);
        }
    }
    return inside;
}

function linesLength(lines: readonly (readonly Point2[])[]): number {
    let length = 0;
    for (const line of lines) {
        for (let i = 1; i < line.length; i++) length += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z);
    }
    return length;
}

function longest(lengths: ReadonlyMap<string, number>): string | undefined {
    let best: [string, number] | undefined;
    for (const entry of lengths) if (!best || entry[1] > best[1]) best = entry;
    return best?.[0];
}

interface Box {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
}

function boxOf(lines: readonly (readonly Point2[])[]): Box {
    const box = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    for (const line of lines) {
        for (const p of line) {
            box.minX = Math.min(box.minX, p.x);
            box.minZ = Math.min(box.minZ, p.z);
            box.maxX = Math.max(box.maxX, p.x);
            box.maxZ = Math.max(box.maxZ, p.z);
        }
    }
    return box;
}

const overlap = (a: Box, b: Box): boolean => a.minX <= b.maxX && b.minX <= a.maxX && a.minZ <= b.maxZ && b.minZ <= a.maxZ;

const grow = (box: Box, m: number): Box => ({ minX: box.minX - m, minZ: box.minZ - m, maxX: box.maxX + m, maxZ: box.maxZ + m });
