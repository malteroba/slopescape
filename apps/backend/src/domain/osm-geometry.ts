import type { BoundingBox } from './bounding-box';
import { type LonLat, type OsmElement, type OsmRelationMember, isClosedRing, isRoute } from './osm-element';

const samePoint = (a: LonLat | undefined, b: LonLat | undefined): boolean =>
    a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];

/**
 * Joins the member ways of a multipolygon into closed rings: ways that share an end point are chained (reversed if
 * needed) until the chain closes. Chains that do not close, e.g. because the relation is broken, are dropped.
 */
export function assembleRings(lines: readonly (readonly LonLat[])[]): LonLat[][] {
    const rings: LonLat[][] = [];
    const open: LonLat[][] = [];
    for (const line of lines) {
        if (line.length < 2) continue;
        (isClosedRing(line) ? rings : open).push([...line]);
    }
    while (open.length > 0) {
        let ring = open.pop()!;
        let extended = true;
        while (extended && !samePoint(ring[0], ring[ring.length - 1])) {
            extended = false;
            const end = ring[ring.length - 1];
            for (let i = 0; i < open.length; i++) {
                const other = open[i]!;
                if (samePoint(other[0], end)) ring = ring.concat(other.slice(1));
                else if (samePoint(other[other.length - 1], end)) ring = ring.concat(other.slice(0, -1).reverse());
                else continue;
                open.splice(i, 1);
                extended = true;
                break;
            }
        }
        if (isClosedRing(ring)) rings.push(ring);
    }
    return rings;
}

interface ClipEdge {
    inside(point: LonLat): boolean;
    /** Where the segment a–b crosses the edge. */
    cross(a: LonLat, b: LonLat): LonLat;
}

function clipEdges(bbox: BoundingBox): ClipEdge[] {
    const atLon =
        (lon: number) =>
        (a: LonLat, b: LonLat): LonLat => [lon, a[1] + ((lon - a[0]) / (b[0] - a[0])) * (b[1] - a[1])];
    const atLat =
        (lat: number) =>
        (a: LonLat, b: LonLat): LonLat => [a[0] + ((lat - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), lat];
    return [
        { inside: (p) => p[0] >= bbox.minLon, cross: atLon(bbox.minLon) },
        { inside: (p) => p[0] <= bbox.maxLon, cross: atLon(bbox.maxLon) },
        { inside: (p) => p[1] >= bbox.minLat, cross: atLat(bbox.minLat) },
        { inside: (p) => p[1] <= bbox.maxLat, cross: atLat(bbox.maxLat) },
    ];
}

/**
 * The part of a polygon ring inside the box (Sutherland–Hodgman), as an open ring (last point ≠ first); empty if
 * nothing is left. A concave ring leaving and re-entering the box gets zero-width connections along the box edge,
 * which do not change its area.
 */
export function clipRing(ring: readonly LonLat[], bbox: BoundingBox): LonLat[] {
    let points: LonLat[] = isClosedRing(ring) ? ring.slice(0, -1) : [...ring];
    for (const edge of clipEdges(bbox)) {
        const clipped: LonLat[] = [];
        points.forEach((current, i) => {
            const previous = points[(i + points.length - 1) % points.length]!;
            if (edge.inside(current)) {
                if (!edge.inside(previous)) clipped.push(edge.cross(previous, current));
                clipped.push(current);
            } else if (edge.inside(previous)) {
                clipped.push(edge.cross(previous, current));
            }
        });
        points = clipped;
        if (points.length === 0) break;
    }
    return points.length >= 3 ? points : [];
}

/** The parts of a polyline inside the box (Liang–Barsky per segment); a line leaving and re-entering it is split. */
export function clipLine(line: readonly LonLat[], bbox: BoundingBox): LonLat[][] {
    const pieces: LonLat[][] = [];
    let current: LonLat[] = [];
    const flush = (): void => {
        if (current.length >= 2) pieces.push(current);
        current = [];
    };
    for (let i = 1; i < line.length; i++) {
        const a = line[i - 1]!;
        const b = line[i]!;
        const range = clipSegment(a, b, bbox);
        if (!range) {
            flush();
            continue;
        }
        const [t0, t1] = range;
        const at = (t: number): LonLat => (t === 0 ? a : t === 1 ? b : [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        if (t0 > 0) flush();
        if (current.length === 0) current.push(at(t0));
        current.push(at(t1));
        if (t1 < 1) flush();
    }
    flush();
    return pieces;
}

/** Parameter range `[t0, t1]` of the segment a–b inside the box, or undefined if it misses it. */
function clipSegment(a: LonLat, b: LonLat, bbox: BoundingBox): [number, number] | undefined {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    let t0 = 0;
    let t1 = 1;
    const checks: [number, number][] = [
        [-dx, a[0] - bbox.minLon],
        [dx, bbox.maxLon - a[0]],
        [-dy, a[1] - bbox.minLat],
        [dy, bbox.maxLat - a[1]],
    ];
    for (const [p, q] of checks) {
        if (p === 0) {
            if (q < 0) return undefined;
            continue;
        }
        const t = q / p;
        if (p < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
        if (t0 > t1) return undefined;
    }
    return [t0, t1];
}

/**
 * A route relation (`isRoute`) cut to the box, as cached per tile: node members inside it, the pieces of way members
 * inside it (one member per piece, `clipLine`); members without geometry are kept. Undefined if nothing of the route is
 * left; every member keeps its place in the whole route (`index`). Long routes (a bus line through a whole valley) would otherwise be stored with all their ways in every tile they
 * pass; `mergeElements` joins the pieces of adjacent tiles again. Other elements are returned as they are.
 */
export function clipRouteToBox(element: OsmElement, bbox: BoundingBox): OsmElement | undefined {
    if (element.type !== 'relation' || !isRoute(element)) return element;
    const members = element.members.flatMap((original, i): OsmRelationMember[] => {
        const member = { ...original, index: original.index ?? i };
        if (member.geometry.length === 0) return [member];
        if (member.geometry.length === 1) {
            const [lon, lat] = member.geometry[0]!;
            return bbox.contains({ lon, lat }) ? [member] : [];
        }
        return clipLine(member.geometry, bbox).map((geometry) => ({ ...member, geometry }));
    });
    return members.some((member) => member.geometry.length > 0) ? { ...element, members } : undefined;
}
