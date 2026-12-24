import type { GeoPoint } from '@/domain/bounding-box';

const SEMI_MAJOR_AXIS = 6_378_137;
const FLATTENING = 1 / 298.257222101;
const SCALE = 0.9996;
const FALSE_EASTING = 500_000;
const DEGREES = 180 / Math.PI;

/**
 * The place of UTM coordinates (northern hemisphere, metres), by the series of Snyder, "Map Projections" (1987), p. 63;
 * accurate to well below a metre inside the zone.
 */
export function fromUtm(zone: number, easting: number, northing: number): GeoPoint {
    const e2 = FLATTENING * (2 - FLATTENING);
    const ep2 = e2 / (1 - e2);
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const mu = northing / SCALE / (SEMI_MAJOR_AXIS * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
    // the latitude with the same northing on the central meridian
    const foot =
        mu +
        ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
        ((21 * e1 ** 2) / 16) * Math.sin(4 * mu) +
        ((151 * e1 ** 3) / 96) * Math.sin(6 * mu);
    const c = ep2 * Math.cos(foot) ** 2;
    const t = Math.tan(foot) ** 2;
    const w = 1 - e2 * Math.sin(foot) ** 2;
    const n = SEMI_MAJOR_AXIS / Math.sqrt(w);
    const r = (SEMI_MAJOR_AXIS * (1 - e2)) / w ** 1.5;
    const d = (easting - FALSE_EASTING) / (n * SCALE);
    const lat = foot - ((n * Math.tan(foot)) / r) * (d ** 2 / 2 - ((5 + 3 * t + 10 * c - 4 * c ** 2 - 9 * ep2) * d ** 4) / 24);
    const lon = (d - ((1 + 2 * t + c) * d ** 3) / 6) / Math.cos(foot);
    return { lon: lon * DEGREES + zone * 6 - 183, lat: lat * DEGREES };
}
