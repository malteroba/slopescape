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
    role: string;
    /** Geometry of way members; empty for nodes and relations. */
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
