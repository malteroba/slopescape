import type { GeoPoint } from '@/domain/shared/geo';

/** A stop of a bus route: an OSM node mapped as its stop or platform. */
export interface BusRouteStop {
    /** OSM node; a platform has the id of its bus stop among the points of interest. */
    id: string;
    position: GeoPoint;
}

/** One direction of a bus line from an OSM route relation, as far as it runs through the region (FR-FEAT-020). */
export interface BusRoute {
    id: string;
    /** Line number, e.g. `40`. */
    ref?: string;
    name?: string;
    /** First and last stop, e.g. `Bezau`, `Damüls Kirche`. */
    from?: string;
    to?: string;
    operator?: string;
    network?: string;
    /** `#rrggbb`. */
    colour?: string;
    stops: BusRouteStop[];
    lines: GeoPoint[][];
}

export interface BusRoutes {
    routes: BusRoute[];
    attribution: string;
}
