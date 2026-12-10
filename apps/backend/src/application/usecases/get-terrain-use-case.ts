import type { ElevationTileSource } from '@/application/ports/elevation-tile-source';
import type { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import type { ElevationGrid } from '@/domain/elevation-grid';
import { mosaic } from '@/domain/grid-operations';
import { computeTargetGridSpec } from '@/domain/grid-spec';
import type { RegionLimits } from '@/domain/region-limits';

export interface TerrainResult {
    grid: ElevationGrid;
    source: string;
    attribution: string;
}

export class GetTerrainUseCase {
    constructor(
        private readonly tileSource: ElevationTileSource,
        private readonly limits: RegionLimits
    ) {}

    async execute(bbox: BoundingBox, maxSize?: number): Promise<TerrainResult> {
        this.limits.assertWithinLimits(bbox);
        const target = computeTargetGridSpec(bbox, this.tileSource.nativeResolutionArcSec, this.limits, maxSize);
        const windows = await Promise.all(DemTileId.coveringBox(bbox).map((tile) => this.readWindow(tile, bbox)));
        const grid = mosaic(
            windows.filter((w): w is ElevationGrid => w !== undefined),
            target,
            'zero'
        );
        return { grid, source: this.tileSource.sourceId, attribution: this.tileSource.attribution };
    }

    private async readWindow(tile: DemTileId, bbox: BoundingBox): Promise<ElevationGrid | undefined> {
        const part = bbox.intersection(tile.bounds());
        return part && this.tileSource.readTileWindow(tile, part);
    }
}
