import type { ElevationSource } from '@/application/ports/elevation-source';
import type { BoundingBox } from '@/domain/bounding-box';
import type { ElevationGrid } from '@/domain/elevation-grid';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { computeTargetGridSpec } from '@/domain/grid-spec';
import type { RegionLimits } from '@/domain/region-limits';

export interface TerrainResult {
    grid: ElevationGrid;
    source: string;
    verticalDatum: string;
    attribution: string;
}

/**
 * Elevation grid of a region from the first source (priority order, finest first) that covers it completely
 * (FR-TERRAIN-008/009, ADR-0022); the whole grid comes from that one source.
 */
export class GetTerrainUseCase {
    constructor(
        private readonly sources: readonly ElevationSource[],
        private readonly limits: RegionLimits
    ) {}

    async execute(bbox: BoundingBox, maxSize?: number): Promise<TerrainResult> {
        this.limits.assertWithinLimits(bbox);
        for (const source of this.sources) {
            const target = computeTargetGridSpec(bbox, source.nativeResolution, this.limits, maxSize);
            const grid = await source.readRegion(bbox, target);
            if (grid) {
                return { grid, source: source.id, verticalDatum: source.verticalDatum, attribution: source.attribution };
            }
        }
        throw new ElevationDataUnavailableError('No elevation source covers the region.');
    }
}
