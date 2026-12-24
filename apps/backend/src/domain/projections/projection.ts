import type { GeoPoint } from '../bounding-box';

/** A point in a projected CRS, metres east (`x`) and north (`y`). */
export interface ProjectedPoint {
    x: number;
    y: number;
}

/** Maps geographic coordinates to the planar coordinates of one projected CRS. */
export interface Projection {
    readonly epsg: number;
    forward(point: GeoPoint): ProjectedPoint;
}
