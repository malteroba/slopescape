import type { BoundingBox } from '@/domain/bounding-box';
import type { DemTileId } from '@/domain/dem-tile-id';
import type { ElevationGrid } from '@/domain/elevation-grid';

export interface ElevationTileSource {
    readonly sourceId: string;
    readonly attribution: string;
    readonly nativeResolutionArcSec: number;

    /**
     * Reads the native-resolution samples of `tile` covering `bbox` (which lies within the tile).
     * The returned grid's bbox is aligned to the source pixels and may be slightly larger than `bbox`.
     * Resolves to `undefined` if the source has no data for this tile (e.g. open sea).
     */
    readTileWindow(tile: DemTileId, bbox: BoundingBox): Promise<ElevationGrid | undefined>;
}
