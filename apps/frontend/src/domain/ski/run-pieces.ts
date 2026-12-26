import { distanceToSegment } from '@/domain/geometry/polygon-2d';
import type { SkiRun } from '@/domain/map-data/ski-feature';
import type { Point2 } from '@/domain/shared/point';
import { CONNECT_DISTANCE_M, groupKey, groupRunsBy } from './ski-targets';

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
    const groups = groupRunsBy(runs, lines, keysOf).map(({ key, members }) => ({ key, members }));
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
