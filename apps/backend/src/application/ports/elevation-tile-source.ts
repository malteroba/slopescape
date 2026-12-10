import type { DemTileId } from '@/domain/dem-tile-id';
import type { ElevationGrid } from '@/domain/elevation-grid';
import type { GridSpec } from '@/domain/grid-spec';

export interface ElevationTileSource {
    readonly sourceId: string;
    readonly attribution: string;
    readonly nativeResolutionArcSec: number;

    /** Reads the part of `tile` covered by `target`, resampled to the target grid. */
    readWindow(tile: DemTileId, target: GridSpec): Promise<ElevationGrid>;
}
