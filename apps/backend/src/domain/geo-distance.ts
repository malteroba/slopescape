import { BoundingBox, type GeoPoint } from './bounding-box';

const EARTH_RADIUS_KM = 6371.0088;
const KM_PER_DEGREE = (Math.PI / 180) * EARTH_RADIUS_KM;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/** Great-circle distance (haversine). */
export function distanceKm(a: GeoPoint, b: GeoPoint): number {
    const h =
        Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lon - a.lon) / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The box containing the circle around `centre`, cut at the poles and the date line. */
export function boxAround({ lon, lat }: GeoPoint, radiusKm: number): BoundingBox {
    const dLat = radiusKm / KM_PER_DEGREE;
    const dLon = dLat / Math.max(0.01, Math.cos(toRad(lat)));
    return BoundingBox.create(Math.max(-180, lon - dLon), Math.max(-90, lat - dLat), Math.min(180, lon + dLon), Math.min(90, lat + dLat));
}
