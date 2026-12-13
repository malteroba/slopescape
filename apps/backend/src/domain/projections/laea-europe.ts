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

// GRS80 ellipsoid (ETRS89)
const A = 6_378_137;
const F = 1 / 298.257222101;
const E2 = 2 * F - F * F;
const E = Math.sqrt(E2);
const LAT0 = (52 * Math.PI) / 180;
const LON0 = (10 * Math.PI) / 180;
const FALSE_EASTING = 4_321_000;
const FALSE_NORTHING = 3_210_000;

/** Authalic `q` of a latitude (EPSG Guidance Note 7-2, Lambert Azimuthal Equal Area). */
function q(lat: number): number {
    const s = Math.sin(lat);
    return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
}

const QP = q(Math.PI / 2);
const RQ = A * Math.sqrt(QP / 2);
const BETA0 = Math.asin(q(LAT0) / QP);
const D = (A * (Math.cos(LAT0) / Math.sqrt(1 - E2 * Math.sin(LAT0) ** 2))) / (RQ * Math.cos(BETA0));

/**
 * EPSG:3035, ETRS89 / LAEA Europe: Lambert azimuthal equal-area on the GRS80 ellipsoid, centred on 52° N 10° E
 * (ellipsoidal formulas of EPSG Guidance Note 7-2). ETRS89 is taken as WGS84 (< 1 m difference).
 */
export const LAEA_EUROPE: Projection = {
    epsg: 3035,
    forward({ lon, lat }: GeoPoint): ProjectedPoint {
        const beta = Math.asin(q((lat * Math.PI) / 180) / QP);
        const dLon = (lon * Math.PI) / 180 - LON0;
        const b = RQ * Math.sqrt(2 / (1 + Math.sin(BETA0) * Math.sin(beta) + Math.cos(BETA0) * Math.cos(beta) * Math.cos(dLon)));
        return {
            x: FALSE_EASTING + b * D * Math.cos(beta) * Math.sin(dLon),
            y: FALSE_NORTHING + (b / D) * (Math.cos(BETA0) * Math.sin(beta) - Math.sin(BETA0) * Math.cos(beta) * Math.cos(dLon)),
        };
    },
};
