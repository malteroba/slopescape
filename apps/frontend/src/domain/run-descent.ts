/** Ends this close are the same place, not a gap to bridge. */
const SAME_PLACE_M = 1;

/** A point of a run with its true elevation (not exaggerated) in metres. */
export interface ProfilePoint {
    x: number;
    z: number;
    h: number;
}

/** The longest way down along the pieces of a run, measured along the slope. */
export interface Descent {
    /** Length along the slope (horizontal distance and height difference). */
    slopeLengthM: number;
    horizontalLengthM: number;
    /** Sum of the height changes along the way (up and down), for the mean gradient. */
    climbAndDropM: number;
    topM: number;
    bottomM: number;
    /** The way itself, from its start at the top to its end. */
    path: ProfilePoint[];
}

/**
 * The longest descent through the pieces of one run (FR-FEAT-008): what a skier rides from top to bottom, taking the
 * longer branch where the run forks, instead of the sum of all branches.
 *
 * The pieces become a graph: every end of a piece is joined to the nearest point of another piece within `joinM`
 * (OSM pieces often end short of each other, or join a piece in its middle), which splits that piece there. Every part
 * between two such nodes is ridden from its higher to its lower end, so the graph has no cycles and the longest path
 * follows from one pass over the nodes from the highest to the lowest. Gaps bridged by a join count with their length.
 */
export function longestDescent(pieces: readonly (readonly ProfilePoint[])[], joinM: number): Descent | undefined {
    const lines = pieces.filter((piece) => piece.length >= 2);
    if (lines.length === 0) return undefined;

    // positions along each line where it is split: vertex index + fraction of the following segment
    const splits = lines.map((line) => new Set<number>([0, line.length - 1]));
    const joins: { from: { line: number; at: number }; to: { line: number; at: number }; distance: number }[] = [];
    lines.forEach((line, l) => {
        for (const end of [0, line.length - 1]) {
            const nearest = nearestOnOtherLines(lines, l, line[end]!);
            if (!nearest || nearest.distance > joinM) continue;
            splits[nearest.line]!.add(nearest.at);
            joins.push({ from: { line: l, at: end }, to: { line: nearest.line, at: nearest.at }, distance: nearest.distance });
        }
    });

    // nodes: one per split position; parts between consecutive splits and the joins are the edges
    const nodes: ProfilePoint[] = [];
    const nodeIds = new Map<string, number>();
    const nodeAt = (line: number, at: number): number => {
        const key = `${line}:${at}`;
        let id = nodeIds.get(key);
        if (id === undefined) {
            id = nodes.length;
            nodes.push(pointAt(lines[line]!, at));
            nodeIds.set(key, id);
        }
        return id;
    };
    const parts = lines.flatMap((line, l) => {
        const at = [...splits[l]!].sort((a, b) => a - b);
        return at.slice(1).map((to, i) => {
            const points = subLine(line, at[i]!, to);
            return { a: nodeAt(l, at[i]!), b: nodeAt(l, to), points, slope: measure(points).slope };
        });
    });
    // pieces meeting at one place share its node: as two nodes of the same height, joined by an edge that leads one way only,
    // they would cut the descent in half of the cases
    const shared = nodes.map((_, i) => i);
    const gaps: { a: number; b: number }[] = [];
    for (const join of joins) {
        const a = nodeAt(join.from.line, join.from.at);
        const b = nodeAt(join.to.line, join.to.at);
        const [placeA, placeB] = [shared[a]!, shared[b]!];
        if (placeA === placeB) continue;
        // the two ends of a loop stay apart, else it would lead nowhere
        const closesLoop = parts.some(
            (part) =>
                part.slope > SAME_PLACE_M &&
                ((shared[part.a] === placeA && shared[part.b] === placeB) || (shared[part.a] === placeB && shared[part.b] === placeA))
        );
        if (join.distance <= SAME_PLACE_M && !closesLoop) {
            shared.forEach((place, i) => {
                if (place === placeB) shared[i] = placeA;
            });
        } else {
            gaps.push({ a, b });
        }
    }
    const edges: Edge[] = [...parts, ...gaps.map(({ a, b }) => ({ a, b, points: [nodes[a]!, nodes[b]!] }))]
        .filter(({ a, b }) => shared[a] !== shared[b])
        .map(({ a, b, points }) => downhill(shared[a]!, shared[b]!, nodes, points));

    // longest path, nodes from the highest down (ties by id, so the order is strict and the graph acyclic)
    const order = nodes.map((_, i) => i).sort((a, b) => nodes[b]!.h - nodes[a]!.h || a - b);
    const outgoing = new Map<number, Edge[]>();
    for (const edge of edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
    const best = nodes.map((node): Way => ({ slope: 0, horizontal: 0, climbAndDrop: 0, top: node.h, bottom: node.h }));
    for (const id of order) {
        const here = best[id]!;
        for (const edge of outgoing.get(id) ?? []) {
            const there = best[edge.to]!;
            if (here.slope + edge.slope <= there.slope) continue;
            best[edge.to] = {
                slope: here.slope + edge.slope,
                horizontal: here.horizontal + edge.horizontal,
                climbAndDrop: here.climbAndDrop + edge.climbAndDrop,
                top: Math.max(here.top, edge.top),
                bottom: Math.min(here.bottom, edge.bottom),
                last: edge,
            };
        }
    }
    const end = best.reduce((a, b) => (b.slope > a.slope ? b : a));
    if (end.slope <= 0) return undefined;
    const way: ProfilePoint[][] = [];
    for (let edge = end.last; edge; edge = best[edge.from]!.last) way.unshift(edge.points);
    return {
        slopeLengthM: end.slope,
        horizontalLengthM: end.horizontal,
        climbAndDropM: end.climbAndDrop,
        topM: end.top,
        bottomM: end.bottom,
        // consecutive parts share their node
        path: way.flatMap((points, i) => (i === 0 ? points : points.slice(1))),
    };
}

interface Measure {
    slope: number;
    horizontal: number;
    climbAndDrop: number;
    top: number;
    bottom: number;
}

interface Edge extends Measure {
    from: number;
    to: number;
    /** From `from` to `to`. */
    points: ProfilePoint[];
}

/** The longest way to a node, with the edge it arrives by. */
interface Way extends Measure {
    last?: Edge;
}

/** The edge along `points` between two nodes, directed from the higher to the lower one. */
function downhill(a: number, b: number, nodes: readonly ProfilePoint[], points: ProfilePoint[]): Edge {
    const forwards = nodes[a]!.h > nodes[b]!.h || (nodes[a]!.h === nodes[b]!.h && a < b);
    const [from, to] = forwards ? [a, b] : [b, a];
    return { from, to, points: forwards ? points : [...points].reverse(), ...measure(points) };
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
