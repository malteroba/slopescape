import type { ProfilePoint } from '@/domain/feature-info/elevation-profile';

/** Ends this close are the same place, not a gap to bridge. */
const SAME_PLACE_M = 1;
/**
 * Runs are mapped in the direction they are ridden. A piece climbing more than this from its first to its last point is
 * taken as mapped the wrong way round; less is a rise on the way, or noise of the terrain on a flat piece.
 */
const MAX_CLIMB_M = 20;

/** A stretch of one piece of a run between two junctions, in riding direction. */
export interface RunPart {
    /** Index of the piece. */
    piece: number;
    points: ProfilePoint[];
}

/** One way down along the pieces of a run, without forks, measured along the slope. */
export interface Descent {
    /** Length along the slope (horizontal distance and height difference). */
    slopeLengthM: number;
    horizontalLengthM: number;
    /** Sum of the height changes along the way (up and down), for the mean gradient. */
    climbAndDropM: number;
    topM: number;
    bottomM: number;
    /** The way itself, from its start to its end, across bridged gaps. */
    path: ProfilePoint[];
    /** The parts ridden, in order, without the bridged gaps. */
    parts: RunPart[];
    /** Those of `parts` through which this is the longest way; every part of the run belongs to exactly one descent so. */
    ownParts: RunPart[];
}

/**
 * The longest ways down through the pieces of one run (FR-FEAT-008), the longest first: for every part of the run the
 * longest way through it, each way once. Above and below a part the way takes the longer branch where the run forks.
 *
 * The pieces become a graph: every end of a piece is joined to the nearest point of another piece within `joinM`
 * (OSM pieces often end short of each other, or join a piece in its middle), which splits that piece there. The parts
 * between the nodes lead in the direction their piece is ridden (see `MAX_CLIMB_M`), a gap from the end of a piece on to the
 * next, or from another piece to its start. A gap is bridged only where more of the run follows than the gap is long; it
 * counts with its length. Loops are opened at their highest node, so the graph has no cycles and the longest
 * ways follow from one pass over the nodes in each direction.
 *
 * Trails taken both ways (`oneWay` false, e.g. winter hiking) are mapped in any direction: there every part and gap leads from
 * its higher to its lower end.
 */
export function longestDescents(pieces: readonly (readonly ProfilePoint[])[], joinM: number, oneWay = true): Descent[] {
    const { heights, edges } = runGraph(pieces, joinM, oneWay);
    const order = openLoops(heights, edges);
    const into = longestWays(order, edges, 'from', 'to');
    const onwards = longestWays([...order].reverse(), edges, 'to', 'from');

    const descents = new Map<string, { way: Edge[]; own: Edge[] }>();
    for (const edge of edges) {
        if (!edge.part) continue;
        const way = [...follow(into, edge.from, 'from').reverse(), edge, ...follow(onwards, edge.to, 'to')];
        const key = way.map(({ id }) => id).join();
        const known = descents.get(key);
        if (known) known.own.push(edge);
        else descents.set(key, { way, own: [edge] });
    }
    return [...descents.values()].map(({ way, own }) => toDescent(way, own)).sort((a, b) => b.slopeLengthM - a.slopeLengthM);
}

interface Edge {
    id: number;
    from: number;
    to: number;
    /** From `from` to `to`. */
    points: ProfilePoint[];
    slopeM: number;
    /** Undefined: a gap. */
    part?: RunPart;
}

/** The parts of the pieces and the gaps between them as directed edges, and the height of every node. */
function runGraph(pieces: readonly (readonly ProfilePoint[])[], joinM: number, oneWay: boolean): { heights: number[]; edges: Edge[] } {
    const lines = pieces.flatMap((points, piece) =>
        points.length >= 2 ? [{ piece, points: oneWay ? inRidingDirection(points) : points }] : []
    );
    const lineCoordinates = lines.map(({ points }) => points);

    // positions along each line where it is split: vertex index + fraction of the following segment
    const splits = lines.map(({ points }) => new Set<number>([0, points.length - 1]));
    const joins: { line: number; end: number; to: { line: number; at: number }; distance: number }[] = [];
    lines.forEach(({ points }, line) => {
        for (const end of [0, points.length - 1]) {
            const nearest = nearestOnOtherLines(lineCoordinates, line, points[end]!);
            if (!nearest || nearest.distance > joinM) continue;
            splits[nearest.line]!.add(nearest.at);
            joins.push({ line, end, to: nearest, distance: nearest.distance });
        }
    });

    const places: ProfilePoint[] = [];
    const nodeIds = new Map<string, number>();
    const nodeAt = (line: number, at: number): number => {
        const key = `${line}:${at}`;
        let id = nodeIds.get(key);
        if (id === undefined) {
            id = places.length;
            places.push(pointAt(lineCoordinates[line]!, at));
            nodeIds.set(key, id);
        }
        return id;
    };
    const parts = lines.flatMap(({ piece, points: line }, l) => {
        const at = [...splits[l]!].sort((a, b) => a - b);
        return at.slice(1).map((to, i) => {
            const points = subLine(line, at[i]!, to);
            const [from, end] = [nodeAt(l, at[i]!), nodeAt(l, to)];
            if (oneWay || places[from]!.h >= places[end]!.h) return { from, to: end, points, part: { piece, points } };
            points.reverse();
            return { from: end, to: from, points, part: { piece, points } };
        });
    });
    // pieces meeting at one place share its node
    const shared = places.map((_, i) => i);
    const gaps: { from: number; to: number }[] = [];
    for (const { line, end, to, distance } of joins) {
        const own = nodeAt(line, end);
        const other = nodeAt(to.line, to.at);
        if (distance <= SAME_PLACE_M) {
            const [kept, merged] = [shared[own]!, shared[other]!];
            shared.forEach((place, i) => {
                if (place === merged) shared[i] = kept;
            });
            continue;
        }
        const [from, onwards] = (oneWay ? end !== 0 : places[own]!.h >= places[other]!.h) ? [own, other] : [other, own];
        if (places[onwards]!.h - places[from]!.h <= MAX_CLIMB_M) gaps.push({ from, to: onwards });
    }
    const toEdge = (id: number, from: number, to: number, points: ProfilePoint[], part?: RunPart): Edge => ({
        id,
        from: shared[from]!,
        to: shared[to]!,
        points,
        slopeM: measure(points).slope,
        ...(part && { part }),
    });
    const edges = parts
        .map(({ from, to, points, part }, i) => toEdge(i, from, to, points, part))
        // within one place: no way at all, unless it is a loop
        .filter(({ from, to, slopeM }) => from !== to || slopeM > SAME_PLACE_M);
    gaps.forEach(({ from, to }, i) => {
        const gap = toEdge(parts.length + i, from, to, [places[from]!, places[to]!]);
        // a gap back to where the way came from leads nowhere
        if (!reaches(gap.to, gap.from, edges, true)) edges.push(gap);
    });
    return { heights: places.map(({ h }) => h), edges };
}

function inRidingDirection(line: readonly ProfilePoint[]): readonly ProfilePoint[] {
    return line.at(-1)!.h - line[0]!.h > MAX_CLIMB_M ? [...line].reverse() : line;
}

/**
 * The nodes in an order in which every edge leads onwards. Where none is left without an edge into it, the rest contains a
 * loop: it is opened at its highest node, and the edges coming back to
 * it then end in a new node (added to `heights`, the edges are changed).
 */
function openLoops(heights: number[], edges: readonly Edge[]): number[] {
    const order: number[] = [];
    const left = new Set(heights.keys());
    let open = [...edges];
    while (left.size > 0) {
        const entered = new Set(open.map(({ to }) => to));
        const free = [...left].filter((node) => !entered.has(node));
        if (free.length === 0) {
            const loop = [...left].filter((node) => reaches(node, node, open));
            const highest = loop.reduce((a, b) => (heights[b]! > heights[a]! ? b : a));
            const end = heights.push(heights[highest]!) - 1;
            left.add(end);
            for (const edge of open) {
                if (edge.to === highest && reaches(highest, edge.from, open, true)) edge.to = end;
            }
            continue;
        }
        for (const node of free) {
            order.push(node);
            left.delete(node);
        }
        open = open.filter(({ from }) => left.has(from));
    }
    return order;
}

/** Whether edges lead from one node to another; `orSame`: a node reaches itself without any. */
function reaches(from: number, to: number, edges: readonly Edge[], orSame = false): boolean {
    if (orSame && from === to) return true;
    const seen = new Set<number>([from]);
    const next = [from];
    for (let node = next.pop(); node !== undefined; node = next.pop()) {
        for (const edge of edges) {
            if (edge.from !== node) continue;
            if (edge.to === to) return true;
            if (!seen.has(edge.to)) {
                seen.add(edge.to);
                next.push(edge.to);
            }
        }
    }
    return false;
}

/** For every node the last edge of the longest way to it (with `near` and `far` swapped: the first of the longest way from it). */
function longestWays(order: readonly number[], edges: readonly Edge[], near: 'from' | 'to', far: 'from' | 'to'): (Edge | undefined)[] {
    const leaving = new Map<number, Edge[]>();
    for (const edge of edges) leaving.set(edge[near], [...(leaving.get(edge[near]) ?? []), edge]);
    const best: (Edge | undefined)[] = [];
    const gained: number[] = [];
    for (const node of order) {
        for (const edge of leaving.get(node) ?? []) {
            // a gap costs its length, so that none is bridged for less than that
            const gain = (gained[node] ?? 0) + (edge.part ? edge.slopeM : -edge.slopeM);
            if (gain <= (gained[edge[far]] ?? 0)) continue;
            gained[edge[far]] = gain;
            best[edge[far]] = edge;
        }
    }
    return best;
}

/** The edges of a longest way, starting at `node`. */
function follow(best: readonly (Edge | undefined)[], node: number, onwards: 'from' | 'to'): Edge[] {
    const way: Edge[] = [];
    for (let edge = best[node]; edge; edge = best[edge[onwards]]) way.push(edge);
    return way;
}

function toDescent(way: readonly Edge[], own: readonly Edge[]): Descent {
    const partsOf = (edges: readonly Edge[]): RunPart[] => edges.flatMap(({ part }) => (part ? [part] : []));
    // consecutive edges share their node
    const path = way.flatMap(({ points }, i) => (i === 0 ? points : points.slice(1)));
    const { slope, horizontal, climbAndDrop, top, bottom } = measure(path);
    return {
        slopeLengthM: slope,
        horizontalLengthM: horizontal,
        climbAndDropM: climbAndDrop,
        topM: top,
        bottomM: bottom,
        path,
        parts: partsOf(way),
        ownParts: partsOf(own),
    };
}

interface Measure {
    slope: number;
    horizontal: number;
    climbAndDrop: number;
    top: number;
    bottom: number;
}

function measure(points: readonly ProfilePoint[]): Measure {
    let slope = 0;
    let horizontal = 0;
    let climbAndDrop = 0;
    let top = -Infinity;
    let bottom = Infinity;
    points.forEach((p, i) => {
        top = Math.max(top, p.h);
        bottom = Math.min(bottom, p.h);
        if (i === 0) return;
        const q = points[i - 1]!;
        const flat = Math.hypot(p.x - q.x, p.z - q.z);
        slope += Math.hypot(flat, p.h - q.h);
        horizontal += flat;
        climbAndDrop += Math.abs(p.h - q.h);
    });
    return { slope, horizontal, climbAndDrop, top, bottom };
}

/** The point at a position along a line (vertex index plus fraction of the following segment). */
function pointAt(line: readonly ProfilePoint[], at: number): ProfilePoint {
    const i = Math.min(Math.floor(at), line.length - 2);
    const t = at - i;
    const a = line[i]!;
    const b = line[i + 1]!;
    return { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z), h: a.h + t * (b.h - a.h) };
}

/** The part of a line between two positions (`from` < `to`). */
function subLine(line: readonly ProfilePoint[], from: number, to: number): ProfilePoint[] {
    const points = [pointAt(line, from)];
    for (let i = Math.floor(from) + 1; i < to; i++) points.push(line[i]!);
    points.push(pointAt(line, to));
    return points;
}

function nearestOnOtherLines(
    lines: readonly (readonly ProfilePoint[])[],
    self: number,
    p: ProfilePoint
): { line: number; at: number; distance: number } | undefined {
    let best: { line: number; at: number; distance: number } | undefined;
    lines.forEach((line, l) => {
        if (l === self) return;
        for (let i = 1; i < line.length; i++) {
            const a = line[i - 1]!;
            const b = line[i]!;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const lengthSq = dx * dx + dz * dz;
            const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq)) : 0;
            const distance = Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
            if (!best || distance < best.distance) best = { line: l, at: i - 1 + t, distance };
        }
    });
    return best;
}
