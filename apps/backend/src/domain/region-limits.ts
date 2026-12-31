import type { BoundingBox } from './bounding-box';
import { RegionTooLargeError } from './errors';
import { metresPerDegreeLat, metresPerDegreeLon } from './geo-extent';

/** Longest side of a region relative to the side of a square of the maximum area: 50 km at 400 km². */
const MAX_SIDE_RATIO = 2.5;
/** Web Mercator ends here; beyond it a few kilometres can span all tile columns, so degrees count as wide as here. */
const MAX_MERCATOR_LAT = 85;

export class RegionLimits {
    constructor(
        readonly maxAreaKm2: number = 400,
        readonly maxGridSize: number = 1024
    ) {}

    /** The area alone admits strips of any length, which span thousands of map tiles. */
    get maxSideKm(): number {
        return MAX_SIDE_RATIO * Math.sqrt(this.maxAreaKm2);
    }

    accepts(bbox: BoundingBox): boolean {
        return bbox.areaKm2() <= this.maxAreaKm2 && longestSideKm(bbox) <= this.maxSideKm;
    }

    assertWithinLimits(bbox: BoundingBox): void {
        if (this.accepts(bbox)) return;
        const area = bbox.areaKm2();
        throw new RegionTooLargeError(
            area > this.maxAreaKm2
                ? `Region area ${Math.round(area)} km² exceeds limit of ${this.maxAreaKm2} km².`
                : `Region side ${Math.round(longestSideKm(bbox))} km exceeds limit of ${Math.round(this.maxSideKm)} km.`
        );
    }
}

function longestSideKm(bbox: BoundingBox): number {
    const lat = Math.min(MAX_MERCATOR_LAT, Math.abs(bbox.center().lat));
    return Math.max(bbox.widthDeg * metresPerDegreeLon(lat), bbox.heightDeg * metresPerDegreeLat()) / 1000;
}
