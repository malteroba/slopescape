import type { BoundingBox } from './bounding-box';
import { RegionTooLargeError } from './errors';

export class RegionLimits {
    constructor(
        readonly maxAreaKm2: number = 400,
        readonly maxGridSize: number = 1024
    ) {}

    assertWithinLimits(bbox: BoundingBox): void {
        const area = bbox.areaKm2();
        if (area > this.maxAreaKm2) {
            throw new RegionTooLargeError(area, this.maxAreaKm2);
        }
    }
}
