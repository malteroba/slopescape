import type { ElevationTileSource } from '@/application/ports/elevation-tile-source';
import type { GetTerrainUseCase, TerrainResult } from '@/application/usecases/get-terrain-use-case';
import type { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { ElevationDataUnavailableError } from '@/domain/errors';
import { computeTargetGridSpec } from '@/domain/grid-spec';
import type { RegionLimits } from '@/domain/region-limits';

export class TerrainService implements GetTerrainUseCase {
    constructor(
        private readonly tileSource: ElevationTileSource,
        private readonly limits: RegionLimits
    ) {}

    async getTerrain(bbox: BoundingBox, maxSize?: number): Promise<TerrainResult> {
        this.limits.assertWithinLimits(bbox);
        const target = computeTargetGridSpec(bbox, this.tileSource.nativeResolutionArcSec, this.limits, maxSize);
        const tiles = DemTileId.coveringBox(bbox);
        // TODO(M1): mosaic multiple tiles; the first slice supports regions inside a single 1° tile only.
        const [tile] = tiles;
        if (tiles.length !== 1 || !tile) {
            throw new ElevationDataUnavailableError(`Region spans ${tiles.length} DEM tiles; only single-tile regions are supported yet.`);
        }
        const grid = await this.tileSource.readWindow(tile, target);
        return { grid, source: this.tileSource.sourceId, attribution: this.tileSource.attribution };
    }
}
