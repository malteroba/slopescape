import { InvalidBoundingBoxError } from './errors';

export interface GeoPoint {
    lon: number;
    lat: number;
}

const EARTH_RADIUS_KM = 6371.0088;
const toRad = (deg: number): number => (deg * Math.PI) / 180;

export class BoundingBox {
    private constructor(
        readonly minLon: number,
        readonly minLat: number,
        readonly maxLon: number,
        readonly maxLat: number
    ) {}

    static create(minLon: number, minLat: number, maxLon: number, maxLat: number): BoundingBox {
        const values = [minLon, minLat, maxLon, maxLat];
        if (values.some((v) => !Number.isFinite(v))) {
            throw new InvalidBoundingBoxError('Bounding box values must be finite numbers.');
        }
        if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
            throw new InvalidBoundingBoxError('Bounding box is outside the WGS84 range.');
        }
        if (minLon >= maxLon || minLat >= maxLat) {
            throw new InvalidBoundingBoxError('Bounding box requires minLon < maxLon and minLat < maxLat.');
        }
        return new BoundingBox(minLon, minLat, maxLon, maxLat);
    }

    get widthDeg(): number {
        return this.maxLon - this.minLon;
    }

    get heightDeg(): number {
        return this.maxLat - this.minLat;
    }

    center(): GeoPoint {
        return { lon: (this.minLon + this.maxLon) / 2, lat: (this.minLat + this.maxLat) / 2 };
    }

    areaKm2(): number {
        return EARTH_RADIUS_KM ** 2 * toRad(this.widthDeg) * Math.abs(Math.sin(toRad(this.maxLat)) - Math.sin(toRad(this.minLat)));
    }

    intersects(other: BoundingBox): boolean {
        return this.minLon < other.maxLon && this.maxLon > other.minLon && this.minLat < other.maxLat && this.maxLat > other.minLat;
    }

    /** Overlapping part of both boxes, or `undefined` if they do not overlap with a positive area. */
    intersection(other: BoundingBox): BoundingBox | undefined {
        if (!this.intersects(other)) {
            return undefined;
        }
        return new BoundingBox(
            Math.max(this.minLon, other.minLon),
            Math.max(this.minLat, other.minLat),
            Math.min(this.maxLon, other.maxLon),
            Math.min(this.maxLat, other.maxLat)
        );
    }

    /** Smallest box containing both. */
    union(other: BoundingBox): BoundingBox {
        return new BoundingBox(
            Math.min(this.minLon, other.minLon),
            Math.min(this.minLat, other.minLat),
            Math.max(this.maxLon, other.maxLon),
            Math.max(this.maxLat, other.maxLat)
        );
    }

    containsBox(other: BoundingBox): boolean {
        return other.minLon >= this.minLon && other.maxLon <= this.maxLon && other.minLat >= this.minLat && other.maxLat <= this.maxLat;
    }

    contains(point: GeoPoint): boolean {
        return point.lon >= this.minLon && point.lon <= this.maxLon && point.lat >= this.minLat && point.lat <= this.maxLat;
    }
}
