import { cableProfile } from './cable-profile';
import { type Point2, clipToBounds, densify, project, sampleSpacing } from './feature-layers';
import type { Vec3 } from './geo';
import { LocalProjection } from './local-projection';
import type { HexColor, LiftStyle, PisteStyle } from './rendering-style';
import { type SkiFeature, type SkiLift, type SkiRun, isAerialLift } from './ski-feature';
import { runColor } from './ski-feature-style';
import { type TerrainModel, terrainHeightAt } from './terrain-model';

/** One line of the details panel, e.g. `Length` – `1.8 km`. */
export interface FeatureFact {
    label: string;
    value: string;
}

/** What the hover flag and the details panel show about a lift or a run (FR-FEAT-008). */
export interface FeatureInfo {
    kind: 'lift' | 'run';
    title: string;
    /** Short line for the flag, e.g. `Chair lift · 8 seats · 4:30 min`. */
    subtitle: string;
    /** Kind line of the panel, e.g. `Chair lift` or `Run · Intermediate`. */
    category: string;
    color: HexColor;
    facts: FeatureFact[];
}

/**
 * Something the pointer can hover and select: one lift, or the pieces of one run (FR-FEAT-008). `lines` are in the
 * local frame (cables at their height, runs on the surface) and serve for picking and highlighting; `areas` are the
 * outer rings of runs mapped as areas (x/z), picked by the ground point under the pointer.
 */
export interface FeatureTarget {
    id: string;
    info: FeatureInfo;
    lines: Vec3[][];
    areas: Point2[][];
}

/** Lines are lifted this far above the drawn ones, so that the highlight is not hidden by them. */
const HIGHLIGHT_LIFT_M = 1.5;
/** Pieces of unnamed runs closer than this at an end belong together. */
const CONNECT_DISTANCE_M = 25;
/** Gradients are measured over this horizontal distance (shorter dips and bumps of the DEM are smoothed out). */
const GRADIENT_WINDOW_M = 30;

/** Targets of the lifts: every lift on its own. */
export function buildLiftTargets(features: readonly SkiFeature[], model: TerrainModel, style: LiftStyle): FeatureTarget[] {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const groundY = (p: Point2): number => terrainHeightAt(model, p.x, p.z);
    const lifts = features.filter((feature): feature is SkiLift => feature.kind === 'lift');
    return lifts.flatMap((lift, index) => {
        const aerial = isAerialLift(lift);
        const lines: Vec3[][] = [];
        const ground: Vec3[][] = [];
        for (const line of lift.lines) {
            const points = project(line, projection);
            if (points.length < 2) continue;
            ground.push(points.map((p) => ({ x: p.x, y: groundY(p), z: p.z })));
            if (aerial) {
                const tops = cableProfile(points, groundY, {
                    stationHeight: style.cableHeight,
                    minPylonHeight: style.pylonMinHeight,
                    maxPylonHeight: style.pylonMaxHeight,
                    clearance: style.cableClearance,
                    spacing,
                });
                const cable = points.map((p, i) => ({ x: p.x, y: tops[i]!, z: p.z }));
                lines.push(...clipVec3(cable, model));
            } else {
                for (const piece of clipToBounds(points, model.bounds)) {
                    lines.push(
                        densify(piece, spacing * 2).map((p) => ({ x: p.x, y: groundY(p) + style.surfaceOffset + HIGHLIGHT_LIFT_M, z: p.z }))
                    );
                }
            }
        }
        if (lines.length === 0) return [];
        return [{ id: `lift-${index}`, info: liftInfo(lift, ground, model.verticalExaggeration, style.color), lines, areas: [] }];
    });
}

/** Targets of the runs: the pieces of one run together (`groupRuns`). */
export function buildRunTargets(features: readonly SkiFeature[], model: TerrainModel, style: PisteStyle): FeatureTarget[] {
    const projection = new LocalProjection(model.origin);
    const spacing = sampleSpacing(model);
    const runs = features.filter((feature): feature is SkiRun => feature.kind === 'run' && !feature.tunnel);
    const projected = runs.map((run) => run.lines.map((line) => project(line, projection)));
    return groupRuns(runs, projected).flatMap((members, index) => {
        const lines: Vec3[][] = [];
        const areas: Point2[][] = [];
        const profiles: Vec3[][] = [];
        for (const member of members) {
            const run = runs[member]!;
            for (const points of projected[member]!) {
                if (run.isArea) {
                    if (points.length >= 3) areas.push(points);
                    const ring = [...points, points[0]!];
                    for (const piece of clipToBounds(ring, model.bounds))
                        lines.push(drape(densify(piece, spacing * 2), model, style.offset));
                    continue;
                }
                for (const piece of clipToBounds(points, model.bounds)) {
                    const draped = drape(densify(piece, spacing * 2), model, style.offset);
                    lines.push(draped);
                    profiles.push(draped);
                }
            }
        }
        if (lines.length === 0) return [];
        const runsOfGroup = members.map((member) => runs[member]!);
        const info = runInfo(runsOfGroup, profiles, model.verticalExaggeration, style.offset, runColor(runsOfGroup[0]!, style.colors));
        return [{ id: `run-${index}`, info, lines, areas }];
    });
}

/**
 * Pieces of the same run, as indices into `runs`: pieces with the same name, or else the same number (`ref`), that
 * touch each other (OSM splits a run into many ways; two "Run 1" in different parts of a ski area stay apart).
 * Pieces without name and number belong together where they touch and have the same difficulty.
 */
export function groupRuns(runs: readonly SkiRun[], lines: readonly (readonly Point2[])[][]): number[][] {
    const parent = runs.map((_, i) => i);
    const find = (i: number): number => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]!]!;
        return i;
    };
    const byKey = new Map<string, number[]>();
    runs.forEach((run, i) => {
        const key = groupKey(run);
        if (key === undefined) return;
        const list = byKey.get(key) ?? [];
        list.push(i);
        byKey.set(key, list);
    });
    for (const members of byKey.values()) {
        for (let a = 0; a < members.length; a++) {
            for (let b = a + 1; b < members.length; b++) {
                const [i, j] = [members[a]!, members[b]!];
                if (find(i) !== find(j) && touch(lines[i]!, lines[j]!)) parent[find(i)] = find(j);
            }
        }
    }
    const groups = new Map<number, number[]>();
    runs.forEach((_, i) => {
        const root = find(i);
        const list = groups.get(root) ?? [];
        list.push(i);
        groups.set(root, list);
    });
    return [...groups.values()];
}

function groupKey(run: SkiRun): string | undefined {
    const name = run.name?.trim().toLowerCase();
    if (name) return `name:${name}`;
    if (run.ref) return `ref:${run.ref.trim().toLowerCase()}`;
    // areas without a name stay on their own
    return run.isArea ? undefined : `unnamed:${run.uses.join(',')}:${run.difficulty ?? ''}`;
}

/** An end of one piece lies near the other piece, or the other way round. */
function touch(a: readonly (readonly Point2[])[], b: readonly (readonly Point2[])[]): boolean {
    return endsNear(a, b) || endsNear(b, a);
}

function endsNear(from: readonly (readonly Point2[])[], to: readonly (readonly Point2[])[]): boolean {
    for (const line of from) {
        for (const end of [line[0], line.at(-1)]) {
            if (!end) continue;
            for (const other of to) {
                for (let i = 0; i < other.length; i++) {
                    const a = other[i]!;
                    const b = other[Math.min(i + 1, other.length - 1)]!;
                    if (distanceToSegment(end, a, b) <= CONNECT_DISTANCE_M) return true;
                }
            }
        }
    }
    return false;
}

function distanceToSegment(p: Point2, a: Point2, b: Point2): number {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq)) : 0;
    return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}

function drape(points: readonly Point2[], model: TerrainModel, offset: number): Vec3[] {
    return points.map((p) => ({ x: p.x, y: terrainHeightAt(model, p.x, p.z) + offset + HIGHLIGHT_LIFT_M, z: p.z }));
}

/** Clips a line with heights to the terrain's x/z bounds (cables keep their straight spans). */
function clipVec3(points: readonly Vec3[], model: TerrainModel): Vec3[][] {
    const pieces = clipToBounds(points, model.bounds);
    // `clipToBounds` keeps x/z only; heights are interpolated along the original segments
    return pieces.map((piece) => piece.map((p) => ({ x: p.x, y: heightAlong(points, p), z: p.z })));
}

function heightAlong(points: readonly Vec3[], p: Point2): number {
    let best = { distance: Infinity, y: points[0]!.y };
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const lengthSq = dx * dx + dz * dz;
        const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq)) : 0;
        const distance = Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
        if (distance < best.distance) best = { distance, y: a.y + t * (b.y - a.y) };
    }
    return best.y;
}

// --- lifts ---------------------------------------------------------------------------------------------------------

const LIFT_TYPE_NAMES: Readonly<Record<string, string>> = {
    'cable_car': 'Cable car',
    'gondola': 'Gondola',
    'mixed_lift': 'Combined lift',
    'chair_lift': 'Chair lift',
    'drag_lift': 'Drag lift',
    't-bar': 'T-bar',
    'j-bar': 'J-bar',
    'platter': 'Platter lift',
    'rope_tow': 'Rope tow',
    'magic_carpet': 'Magic carpet',
    'zip_line': 'Zip line',
    'funicular': 'Funicular',
    'railway': 'Railway',
};

/** Seats on chairs, places in cabins. */
const CHAIR_TYPES = new Set(['chair_lift', 'mixed_lift']);

export function liftTypeName(liftType: string | undefined): string {
    if (liftType === undefined) return 'Lift';
    return LIFT_TYPE_NAMES[liftType] ?? capitalise(liftType.replace(/[_-]/g, ' '));
}

function liftInfo(lift: SkiLift, ground: readonly Vec3[][], exaggeration: number, color: HexColor): FeatureInfo {
    const type = liftTypeName(lift.liftType);
    const title = lift.name ?? (lift.ref !== undefined ? `${type} ${lift.ref}` : type);
    // the longest line is the lift itself; others are rare extra pieces
    const line = [...ground].sort((a, b) => horizontalLength(b) - horizontalLength(a))[0] ?? [];
    const first = line[0];
    const last = line.at(-1);
    const lengthM = slopeLength(line, exaggeration);
    const bottomM = first && last ? Math.min(first.y, last.y) / exaggeration : undefined;
    const topM = first && last ? Math.max(first.y, last.y) / exaggeration : undefined;
    const seats =
        lift.occupancy !== undefined ? `${lift.occupancy} ${CHAIR_TYPES.has(lift.liftType ?? '') ? 'seats' : 'persons'}` : undefined;
    const duration = lift.durationS !== undefined ? formatDuration(lift.durationS) : undefined;

    const facts: FeatureFact[] = [];
    const add = (label: string, value: string | undefined): void => {
        if (value !== undefined) facts.push({ label, value });
    };
    add('Number', lift.ref !== undefined && lift.name !== undefined ? lift.ref : undefined);
    add('Length', lengthM > 0 ? formatLength(lengthM) : undefined);
    add('Vertical rise', topM !== undefined && bottomM !== undefined ? `${Math.round(topM - bottomM)} m` : undefined);
    add('Stations', topM !== undefined && bottomM !== undefined ? `${Math.round(bottomM)} m → ${Math.round(topM)} m` : undefined);
    add('Ride time', duration);
    add('Speed', lift.durationS && lengthM > 0 ? `${(lengthM / lift.durationS).toFixed(1)} m/s` : undefined);
    add('Capacity', lift.capacity !== undefined ? `${formatNumber(lift.capacity)} persons/h` : undefined);
    add(CHAIR_TYPES.has(lift.liftType ?? '') ? 'Seats per chair' : 'Per cabin', lift.occupancy?.toString());
    add('Heated seats', yesNo(lift.heating));
    add('Weather hood', yesNo(lift.bubble));
    add('Detachable', yesNo(lift.detachable));

    return {
        kind: 'lift',
        title,
        subtitle: [type, seats, duration].filter((part) => part !== undefined).join(' · '),
        category: type,
        color,
        facts,
    };
}

// --- runs ----------------------------------------------------------------------------------------------------------

const DIFFICULTY_NAMES: Readonly<Record<string, string>> = {
    novice: 'Novice',
    easy: 'Easy',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
    expert: 'Expert',
    freeride: 'Freeride',
    extreme: 'Extreme',
};

const USE_NAMES: Readonly<Record<string, string>> = {
    downhill: 'Run',
    nordic: 'Cross-country trail',
    skitour: 'Ski touring route',
    sled: 'Sledding run',
    hike: 'Winter hiking trail',
    snow_park: 'Snow park',
    playground: 'Ski playground',
    connection: 'Connection',
    fatbike: 'Fat bike trail',
};

const GROOMING_NAMES: Readonly<Record<string, string>> = {
    'classic': 'Groomed',
    'skating': 'Groomed (skating)',
    'classic+skating': 'Groomed (classic and skating)',
    'mogul': 'Moguls',
    'backcountry': 'Not groomed',
    'scooter': 'Scooter track',
};

function runInfo(runs: readonly SkiRun[], profiles: readonly Vec3[][], exaggeration: number, offset: number, color: HexColor): FeatureInfo {
    const first = runs[0]!;
    const name = runs.find((run) => run.name !== undefined)?.name;
    const ref = runs.find((run) => run.ref !== undefined)?.ref;
    const use = first.uses.map((u) => USE_NAMES[u]).find((u) => u !== undefined) ?? 'Run';
    const difficulty = first.difficulty !== undefined ? (DIFFICULTY_NAMES[first.difficulty] ?? capitalise(first.difficulty)) : undefined;
    const title = name ?? (ref !== undefined ? `${use} ${ref}` : difficulty !== undefined ? `${difficulty} ${use.toLowerCase()}` : use);
    const profile = measureProfiles(profiles, exaggeration, offset + HIGHLIGHT_LIFT_M);
    const grooming = runs.map((run) => run.grooming).find((g) => g !== undefined);
    const lit = runs.some((run) => run.lit === true) ? true : runs.some((run) => run.lit === false) ? false : undefined;

    const facts: FeatureFact[] = [];
    const add = (label: string, value: string | undefined): void => {
        if (value !== undefined) facts.push({ label, value });
    };
    add('Number', ref !== undefined && name !== undefined ? ref : undefined);
    add('Difficulty', difficulty);
    if (profile) {
        add('Length', formatLength(profile.lengthM));
        add('Vertical drop', `${Math.round(profile.topM - profile.bottomM)} m`);
        add('Elevation', `${Math.round(profile.topM)} m → ${Math.round(profile.bottomM)} m`);
        add('Gradient', `Ø ${Math.round(profile.meanGradient * 100)} % · max ${Math.round(profile.maxGradient * 100)} %`);
    }
    add('Grooming', grooming !== undefined ? (GROOMING_NAMES[grooming] ?? capitalise(grooming)) : undefined);
    add('Floodlit', yesNo(lit));
    add('Pieces in OSM', runs.length > 1 ? String(runs.length) : undefined);

    const lengthText = profile ? formatLength(profile.lengthM) : undefined;
    return {
        kind: 'run',
        title,
        subtitle: [difficulty ?? (use !== 'Run' ? use : undefined), lengthText].filter((part) => part !== undefined).join(' · '),
        category: difficulty !== undefined ? `${use} · ${difficulty}` : use,
        color,
        facts,
    };
}

interface Profile {
    lengthM: number;
    topM: number;
    bottomM: number;
    /** Length-weighted mean of the gradient (rise over run) along all pieces. */
    meanGradient: number;
    maxGradient: number;
}

/** Length, elevations and gradients of draped lines (scene heights, exaggerated and raised by `offset`). */
function measureProfiles(lines: readonly Vec3[][], exaggeration: number, offset: number): Profile | undefined {
    let lengthM = 0;
    let weighted = 0;
    let maxGradient = 0;
    let topM = -Infinity;
    let bottomM = Infinity;
    for (const line of lines) {
        const heights = line.map((p) => (p.y - offset) / exaggeration);
        const along = [0];
        for (let i = 1; i < line.length; i++)
            along.push(along[i - 1]! + Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z));
        heights.forEach((h) => {
            topM = Math.max(topM, h);
            bottomM = Math.min(bottomM, h);
        });
        const total = along.at(-1) ?? 0;
        lengthM += total;
        // gradient over a window ahead of every point
        let j = 0;
        for (let i = 0; i < line.length; i++) {
            while (j < line.length - 1 && along[j]! - along[i]! < GRADIENT_WINDOW_M) j++;
            const run = along[j]! - along[i]!;
            if (run < GRADIENT_WINDOW_M / 2) break;
            maxGradient = Math.max(maxGradient, Math.abs(heights[j]! - heights[i]!) / run);
        }
        for (let i = 1; i < line.length; i++) {
            const run = along[i]! - along[i - 1]!;
            if (run > 0) weighted += Math.abs(heights[i]! - heights[i - 1]!);
        }
    }
    if (lengthM <= 0) return undefined;
    return { lengthM, topM, bottomM, meanGradient: weighted / lengthM, maxGradient: Math.max(maxGradient, weighted / lengthM) };
}

// --- formatting ----------------------------------------------------------------------------------------------------

function horizontalLength(line: readonly Vec3[]): number {
    let length = 0;
    for (let i = 1; i < line.length; i++) length += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.z - line[i - 1]!.z);
    return length;
}

/** Length along the slope (heights unexaggerated). */
function slopeLength(line: readonly Vec3[], exaggeration: number): number {
    let length = 0;
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!;
        const b = line[i]!;
        length += Math.hypot(b.x - a.x, (b.y - a.y) / exaggeration, b.z - a.z);
    }
    return length;
}

export function formatLength(metres: number): string {
    return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${Math.round(metres / 10) * 10} m`;
}

export function formatDuration(seconds: number): string {
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
}

const formatNumber = (value: number): string => Math.round(value).toLocaleString('en-GB');

const yesNo = (value: boolean | undefined): string | undefined => (value === undefined ? undefined : value ? 'Yes' : 'No');

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
