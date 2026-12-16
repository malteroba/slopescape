import type { GeoExtent } from './geo-extent';

/** `[lon, lat]` in WGS84 degrees. */
export type LonLat = readonly [number, number];

export type OsmTags = Readonly<Record<string, string>>;

export type OsmElementType = 'node' | 'way' | 'relation';

export interface OsmNode {
    type: 'node';
    id: number;
    tags: OsmTags;
    position: LonLat;
}

export interface OsmWay {
    type: 'way';
    id: number;
    tags: OsmTags;
    geometry: readonly LonLat[];
}

export interface OsmRelationMember {
    /** Type and id of the member; missing in elements cached before they were kept. */
    type?: OsmElementType;
    ref?: number;
    role: string;
    /** Place of the member in the whole relation, set when a route is cut to a tile (`clipRouteToBox`) to restore its order. */
    index?: number;
    /** Line of a way member, the position of a node member; empty for relations (and nodes cached before). */
    geometry: readonly LonLat[];
}

export interface OsmRelation {
    type: 'relation';
    id: number;
    tags: OsmTags;
    members: readonly OsmRelationMember[];
}

/** An OSM element with its geometry resolved to coordinates. */
export type OsmElement = OsmNode | OsmWay | OsmRelation;

/** Selects elements by tag: `key` present, or `key=value` when a value is given. */
export interface OsmSelector {
    types: readonly OsmElementType[];
    key: string;
    value?: string;
}

export const osmElementId = (element: OsmElement): string => `${element.type}/${element.id}`;

function elementPoints(element: OsmElement): readonly LonLat[] {
    switch (element.type) {
        case 'node':
            return [element.position];
        case 'way':
            return element.geometry;
        case 'relation':
            return element.members.flatMap((member) => member.geometry);
    }
}

/** Extent of the element's coordinates; undefined for elements without coordinates. */
export function elementExtent(element: OsmElement): GeoExtent | undefined {
    const points = elementPoints(element);
    if (points.length === 0) return undefined;
    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of points) {
        minLon = Math.min(minLon, lon);
        minLat = Math.min(minLat, lat);
        maxLon = Math.max(maxLon, lon);
        maxLat = Math.max(maxLat, lat);
    }
    return { minLon, minLat, maxLon, maxLat };
}

/**
 * Whether the element's extent overlaps the box. A way that only passes the box diagonally can overlap
 * without touching it; layers clip to the box anyway. Elements without coordinates are kept.
 */
export function overlapsBox(element: OsmElement, box: GeoExtent): boolean {
    const e = elementExtent(element);
    return e === undefined || (e.minLon <= box.maxLon && e.maxLon >= box.minLon && e.minLat <= box.maxLat && e.maxLat >= box.minLat);
}

/**
 * Elements of several queries (e.g. adjacent tiles) without duplicates; the first occurrence wins. Routes are clipped
 * to each tile (`clipRouteToBox`), so their members are joined instead, every member once, in the route's order.
 */
export function mergeElements(batches: readonly (readonly OsmElement[])[]): OsmElement[] {
    const byId = new Map<string, OsmElement>();
    const routeMembers = new Map<string, Map<string, OsmRelationMember>>();
    for (const element of batches.flat()) {
        const id = osmElementId(element);
        if (!byId.has(id)) byId.set(id, element);
        if (element.type !== 'relation' || !isRoute(element)) continue;
        const members = routeMembers.get(id) ?? new Map<string, OsmRelationMember>();
        for (const member of element.members) members.set(JSON.stringify(member), member);
        routeMembers.set(id, members);
    }
    return [...byId.values()].map((element) => {
        const members = routeMembers.get(osmElementId(element));
        // in the order of the whole route again (pieces of one way keep theirs)
        const ordered = members && [...members.values()].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        return element.type === 'relation' && ordered ? { ...element, members: ordered } : element;
    });
}

/** A route relation (OSM `type=route`, e.g. a bus line): members are its stops and the ways it runs along. */
export const isRoute = (element: OsmElement): boolean => element.type === 'relation' && element.tags.type === 'route';

/** Whether the element is one the selector asks for. */
export const matchesSelector = (element: OsmElement, { types, key, value }: OsmSelector): boolean =>
    types.includes(element.type) && (value === undefined ? element.tags[key] !== undefined : element.tags[key] === value);

export const matchesAnySelector = (element: OsmElement, selectors: readonly OsmSelector[]): boolean =>
    selectors.some((selector) => matchesSelector(element, selector));

/** A ring is closed when its first and last points are equal. */
export function isClosedRing(points: readonly LonLat[]): boolean {
    const first = points[0];
    const last = points[points.length - 1];
    return points.length >= 4 && first !== undefined && last !== undefined && first[0] === last[0] && first[1] === last[1];
}

/** A node's position, or the centre of a way's or relation's extent (e.g. a parking area mapped as a ring). */
export function elementPosition(element: OsmElement): LonLat | undefined {
    if (element.type === 'node') return element.position;
    const extent = elementExtent(element);
    return extent && [(extent.minLon + extent.maxLon) / 2, (extent.minLat + extent.maxLat) / 2];
}

/** OSM `name`, trimmed; undefined when missing or empty. */
export function nameOf(tags: OsmTags): string | undefined {
    const name = tags.name?.trim();
    return name ? name : undefined;
}
