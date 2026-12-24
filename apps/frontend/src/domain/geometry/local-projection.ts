import type { GeoPoint, Vec3 } from '@/domain/shared/geo';

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * Equirectangular projection into a local metric frame around `origin` (ADR-0005).
 * Three.js axes: x = east, y = up, z = south.
 */
export class LocalProjection {
    private readonly metresPerDegLon: number;
    private readonly metresPerDegLat: number;

    constructor(readonly origin: GeoPoint) {
        this.metresPerDegLat = EARTH_RADIUS_M * toRad(1);
        this.metresPerDegLon = this.metresPerDegLat * Math.cos(toRad(origin.lat));
    }

    toLocal(point: GeoPoint, elevation: number): Vec3 {
        return {
            x: (point.lon - this.origin.lon) * this.metresPerDegLon,
            y: elevation,
            z: -(point.lat - this.origin.lat) * this.metresPerDegLat,
        };
    }
}
