import type { GeoPoint } from './bounding-box';

/** Axis-aligned extent in WGS84 degrees; unlike `BoundingBox` it may be degenerate (a point or a line). */
export interface GeoExtent {
    readonly minLon: number;
    readonly minLat: number;
    readonly maxLon: number;
    readonly maxLat: number;
}

const METRES_PER_DEGREE = (Math.PI * 6_371_008.8) / 180;

export const metresPerDegreeLon = (lat: number): number => METRES_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
export const metresPerDegreeLat = (): number => METRES_PER_DEGREE;

export const extentCenter = (e: GeoExtent): GeoPoint => ({ lon: (e.minLon + e.maxLon) / 2, lat: (e.minLat + e.maxLat) / 2 });

/** Axis-aligned extent of a `widthM` × `heightM` rectangle around `center`, rotated by `bearingDeg`. */
export function extentAround(center: GeoPoint, widthM: number, heightM: number, bearingDeg = 0): GeoExtent {
    const b = (bearingDeg * Math.PI) / 180;
    const halfX = (Math.abs(widthM * Math.cos(b)) + Math.abs(heightM * Math.sin(b))) / 2;
    const halfY = (Math.abs(widthM * Math.sin(b)) + Math.abs(heightM * Math.cos(b))) / 2;
    return expandExtent({ minLon: center.lon, minLat: center.lat, maxLon: center.lon, maxLat: center.lat }, halfX, halfY);
}

/** Grows the extent by `marginXM` east/west and `marginYM` north/south. */
export function expandExtent(e: GeoExtent, marginXM: number, marginYM = marginXM): GeoExtent {
    const dLon = marginXM / metresPerDegreeLon(extentCenter(e).lat);
    const dLat = marginYM / metresPerDegreeLat();
    return { minLon: e.minLon - dLon, minLat: e.minLat - dLat, maxLon: e.maxLon + dLon, maxLat: e.maxLat + dLat };
}

/** Whether `inner` lies completely inside `outer`. */
export const containsExtent = (outer: GeoExtent, inner: GeoExtent): boolean =>
    inner.minLon >= outer.minLon && inner.maxLon <= outer.maxLon && inner.minLat >= outer.minLat && inner.maxLat <= outer.maxLat;

/** Accumulates points into an extent and their centroid. */
export class ExtentBuilder {
    private minLon = Infinity;
    private minLat = Infinity;
    private maxLon = -Infinity;
    private maxLat = -Infinity;
    private sumLon = 0;
    private sumLat = 0;
    private count = 0;

    add(point: GeoPoint): void {
        this.minLon = Math.min(this.minLon, point.lon);
        this.minLat = Math.min(this.minLat, point.lat);
        this.maxLon = Math.max(this.maxLon, point.lon);
        this.maxLat = Math.max(this.maxLat, point.lat);
        this.sumLon += point.lon;
        this.sumLat += point.lat;
        this.count++;
    }

    extent(): GeoExtent | undefined {
        return this.count === 0 ? undefined : { minLon: this.minLon, minLat: this.minLat, maxLon: this.maxLon, maxLat: this.maxLat };
    }

    centroid(): GeoPoint | undefined {
        return this.count === 0 ? undefined : { lon: this.sumLon / this.count, lat: this.sumLat / this.count };
    }
}
