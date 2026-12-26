import { distanceToSegment } from '@/domain/geometry/polygon-2d';
import type { SkiRun } from '@/domain/map-data/ski-feature';
import type { Point2 } from '@/domain/shared/point';

/** Pieces of unnamed runs closer than this at an end belong together. */
const CONNECT_DISTANCE_M = 25;
/**
 * Pieces sharing a name or number belong together up to this gap: OSM pieces of one run often end short of each
 * other (e.g. run 10c in Obertauern, 63 m), while runs sharing a number in different parts of a ski area are far apart.
 */
export const NAMED_CONNECT_DISTANCE_M = 150;

/** A run with all its pieces; a piece shared by several runs is in each of them. */
export interface RunPieces {
    /** Indices of the pieces. */
    members: number[];
    /** The number the pieces share, as mapped; undefined for runs without one. */
    ref?: string;
}

type Lines = readonly (readonly Point2[])[];

/** A number of a run (`10`, `7a`, `6.0`, `W9`, `B`); other entries in the list of numbers are tours along many runs (`The Challenge`). */
const RUN_NUMBER = /\d|^\p{L}{1,2}$/u;

/**
 * The runs made of `runs` (the pieces OSM splits them into), for selecting them. More is joined than by `groupRuns`:
 * - A piece with several numbers (`27;31`) belongs to every one of these runs. Tours in the list are left aside.
 * - Pieces without number and name that leave a run and come back to it are variants of that run.
 */
export function runPieces(runs: readonly SkiRun[], lines: readonly Lines[]): RunPieces[] {
    const groups = groupRunsBy(runs, lines, keysOf);
    const known = groups.filter(({ key }) => isKnown(key));
    const variants = new Map(known.map((group) => [group, [] as number[]]));
    const others = groups.filter((group) => {
        if (isKnown(group.key)) return false;
        const run = runOfVariant(group.members, known, runs, lines);
        if (run) variants.get(run)!.push(...group.members);
        return !run;
    });
    return [...known, ...others].map((group) => {
        const ref = refOf(group.key, runs[group.members[0]!]!);
        return { members: [...group.members, ...(variants.get(group) ?? [])], ...(ref !== undefined && { ref }) };
    });
}

function numbersOf(run: SkiRun): string[] {
    const entries = run.ref?.split(/[;,/]/).map((entry) => entry.trim()) ?? [];
    return entries.filter((entry) => RUN_NUMBER.test(entry));
}

function keysOf(run: SkiRun): string[] {
    const numbers = new Set(numbersOf(run).map((number) => `ref:${number.toLowerCase()}`));
    if (numbers.size > 0) return [...numbers];
    const name = run.name?.trim().toLowerCase();
    if (name) return [`name:${name}`];
    return [run.ref?.trim() ? `tour:${run.ref.trim().toLowerCase()}` : groupKey(run)];
}

const isKnown = (key: string): boolean => key.startsWith('ref:') || key.startsWith('name:');

function refOf(key: string, run: SkiRun): string | undefined {
    if (key.startsWith('tour:')) return run.ref;
    return numbersOf(run).find((number) => key === `ref:${number.toLowerCase()}`);
}

/** The run that `members` both start and end at: the one nearest to both ends. */
function runOfVariant<G extends { members: number[] }>(
    members: readonly number[],
    known: readonly G[],
    runs: readonly SkiRun[],
    lines: readonly Lines[]
): G | undefined {
    const pieces = members.flatMap((member) => lines[member]!).filter((line) => line.length > 0);
    const starts = pieces.map((line) => line[0]!);
    const ends = pieces.map((line) => line.at(-1)!);
    const uses = new Set(members.flatMap((member) => runs[member]!.uses));
    let best: { group: G; distance: number } | undefined;
    for (const group of known) {
        if (!group.members.some((member) => runs[member]!.uses.some((use) => uses.has(use)))) continue;
        const run = group.members.flatMap((member) => lines[member]!);
        const [start, end] = [nearest(starts, run), nearest(ends, run)];
        if (Math.max(start, end) > CONNECT_DISTANCE_M) continue;
        if (!best || start + end < best.distance) best = { group, distance: start + end };
    }
    return best?.group;
}

function nearest(points: readonly Point2[], lines: Lines): number {
    let best = Infinity;
    for (const line of lines) {
        for (let i = 1; i < line.length; i++) {
            for (const p of points) best = Math.min(best, distanceToSegment(p, line[i - 1]!, line[i]!));
        }
    }
    return best;
}

/**
 * Pieces of the same run, as indices into `runs` (OSM splits a run into many ways): pieces with the same key
 * (`groupKey`: number, else name) that come within `NAMED_CONNECT_DISTANCE_M` of each other; two "Run 1" in different
 * parts of a ski area stay apart. Pieces without name and number belong together where they touch
 * (`CONNECT_DISTANCE_M`) and have the same difficulty.
 */
export function groupRuns(runs: readonly SkiRun[], lines: readonly (readonly Point2[])[][]): number[][] {
    return groupRunsBy(runs, lines, (run) => [groupKey(run)]).map(({ members }) => members);
}

/**
 * Like `groupRuns`, with any keys per piece: a piece with several is in a group for each. Keys other than `ref:` and `name:`
 * join only where they touch.
 */
function groupRunsBy(
    runs: readonly SkiRun[],
    lines: readonly (readonly (readonly Point2[])[])[],
    keysOf: (run: SkiRun) => readonly string[]
): { key: string; members: number[] }[] {
    const byKey = new Map<string, number[]>();
    runs.forEach((run, i) => {
        for (const key of keysOf(run)) byKey.set(key, [...(byKey.get(key) ?? []), i]);
    });
    return [...byKey].flatMap(([key, all]) => {
        const distance = key.startsWith('ref:') || key.startsWith('name:') ? NAMED_CONNECT_DISTANCE_M : CONNECT_DISTANCE_M;
        let groups: number[][] = [];
        for (const i of all) {
            const near = groups.filter((group) => group.some((j) => touch(lines[i]!, lines[j]!, distance)));
            groups = [...groups.filter((group) => !near.includes(group)), [...near.flat(), i].sort((a, b) => a - b)];
        }
        return groups.map((members) => ({ key, members }));
    });
}

/**
 * A run joins others by its number, which is more specific than the name (Obertauern: "Panorama" is 10a to 10d, one
 * piece of 10c is misspelt "Panorma"); without a number by its name, whatever the difficulty of the pieces (a run may
 * change colour on its way). Without both, by use and difficulty.
 */
export function groupKey(run: SkiRun): string {
    const ref = run.ref?.trim().toLowerCase();
    if (ref) return `ref:${ref}`;
    const name = run.name?.trim().toLowerCase();
    return name ? `name:${name}` : `unnamed:${run.uses.join(',')}:${run.difficulty ?? ''}`;
}

/** An end of one piece lies within `distance` of the other piece, or the other way round. */
function touch(a: readonly (readonly Point2[])[], b: readonly (readonly Point2[])[], distance: number): boolean {
    return endsNear(a, b, distance) || endsNear(b, a, distance);
}

function endsNear(from: readonly (readonly Point2[])[], to: readonly (readonly Point2[])[], distance: number): boolean {
    for (const line of from) {
        for (const end of [line[0], line.at(-1)]) {
            if (!end) continue;
            for (const other of to) {
                for (let i = 0; i < other.length; i++) {
                    const a = other[i]!;
                    const b = other[Math.min(i + 1, other.length - 1)]!;
                    if (distanceToSegment(end, a, b) <= distance) return true;
                }
            }
        }
    }
    return false;
}
