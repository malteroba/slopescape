import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, type OsmTags, isRoute, nameOf, osmElementId } from './osm-element';
import { clipLine } from './osm-geometry';

/** A stop of a bus route: a member node with the role `stop…` or `platform…` (e.g. `platform_entry_only`). */
export interface BusRouteStop {
    /** OSM node, e.g. `node/123`; the same id as the bus stop among the points of interest if it is a platform. */
    id: string;
    position: LonLat;
}

/**
 * One direction of a bus line from an OSM route relation (`route=bus`), e.g. line 40 from Bezau to Damüls
 * (FR-FEAT-020). Only what lies in the box: the stops inside it and the pieces of its ways clipped to it.
 */
export interface BusRoute {
    /** OSM relation, e.g. `relation/123`. */
    id: string;
    /** Line number, OSM `ref`, e.g. `40`. */
    ref?: string;
    /** OSM `name`, e.g. `Bus 40: Bezau => Damüls`. */
    name?: string;
    /** First and last stop, OSM `from` and `to`; `to` else the last part of the name (after `=>`, `->` or `→`). */
    from?: string;
    to?: string;
    operator?: string;
    /** OSM `network:short`, else `network`; web addresses dropped. */
    network?: string;
    /** OSM `colour` as `#rrggbb`, when mapped as such. */
    colour?: string;
    /** In the order of the route (of one direction). */
    stops: BusRouteStop[];
    /** The ways of the route in the box, a way leaving and re-entering it in pieces. */
    lines: LonLat[][];
}

/** Bus routes (one relation per direction) running through the box. */
export const BUS_ROUTES_LAYER: MapLayerDefinition<BusRoute> = {
    id: 'bus-routes',
    version: 1,
    selectors: [{ types: ['relation'], key: 'route', value: 'bus' }],
    toFeatures: busRoutesFrom,
};

function busRoutesFrom(elements: readonly OsmElement[], bbox: BoundingBox): BusRoute[] {
    const routes: BusRoute[] = [];
    for (const element of elements) {
        if (element.type !== 'relation' || !isRoute(element) || element.tags.route !== 'bus' || isDisused(element.tags)) continue;
        const stops = new Map<string, BusRouteStop>();
        const lines: LonLat[][] = [];
        for (const member of element.members) {
            const [first] = member.geometry;
            if (member.type === 'node' && member.ref !== undefined && first && isStopRole(member.role)) {
                if (bbox.contains({ lon: first[0], lat: first[1] }))
                    stops.set(`node/${member.ref}`, { id: `node/${member.ref}`, position: first });
            } else if (member.type === 'way' && isRouteWayRole(member.role)) {
                lines.push(...clipLine(member.geometry, bbox));
            }
        }
        if (stops.size === 0 && lines.length === 0) continue;
        const { tags } = element;
        const name = nameOf(tags);
        const ref = trimmed(tags.ref);
        const from = trimmed(tags.from);
        const to = trimmed(tags.to) ?? (name !== undefined ? destinationOf(name) : undefined);
        const operator = trimmed(tags.operator);
        const network = [tags['network:short'], tags.network].map(trimmed).find((value) => value && !/^https?:/.test(value));
        const colour = /^#[0-9a-f]{6}$/i.test(tags.colour?.trim() ?? '') ? tags.colour!.trim().toLowerCase() : undefined;
        routes.push({
            id: osmElementId(element),
            ...(ref !== undefined && { ref }),
            ...(name !== undefined && { name }),
            ...(from !== undefined && { from }),
            ...(to !== undefined && { to }),
            ...(operator !== undefined && { operator }),
            ...(network !== undefined && { network }),
            ...(colour !== undefined && { colour }),
            stops: [...stops.values()],
            lines,
        });
    }
    return routes;
}

/** PTv2 roles of stops (`stop`, `stop_exit_only`, `platform`, `platform_entry_only`, …). */
const isStopRole = (role: string): boolean => /^(stop|platform)(_|$)/.test(role);

/** Ways the bus runs along: no role (PTv2), `forward`/`backward` (older routes); platforms mapped as ways are left out. */
const isRouteWayRole = (role: string): boolean => role === '' || role === 'forward' || role === 'backward';

const isDisused = (tags: OsmTags): boolean => tags.disused === 'yes' || tags.state === 'disused';

/** `Bus 40: Bezau => Damüls` → `Damüls`; undefined if the name has no arrow. */
function destinationOf(name: string): string | undefined {
    const parts = name.split(/\s*(?:=>|->|→)\s*/);
    return parts.length > 1 ? trimmed(parts.at(-1)) : undefined;
}

function trimmed(value: string | undefined): string | undefined {
    const text = value?.trim();
    return text ? text : undefined;
}
