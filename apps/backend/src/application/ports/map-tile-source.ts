import type { BoundingBox } from '@/domain/bounding-box';
import type { MapTileId } from '@/domain/map-tile-id';
import type { RasterImage } from '@/domain/raster-image';

/** Raster tiles in the Web Mercator XYZ scheme (256 px), e.g. aerial imagery or a transparent overlay. */
export interface MapTileSource {
    readonly sourceId: string;
    readonly attribution: string;
    /** The terms ask for the attribution on the map itself; otherwise the About dialog is enough (FR-ATTR-001). */
    readonly attributionOnMap: boolean;
    /** Area the source has imagery for; regions outside are not requested from this source. */
    readonly coverage: BoundingBox;
    readonly maxZoom: number;

    /**
     * Resolves to `undefined` if the source has no imagery for this tile (outside its real coverage); parts of a tile
     * without imagery (at the coverage border) are transparent. Rejects without a download once `signal` aborts.
     */
    readTile(tile: MapTileId, signal?: AbortSignal): Promise<RasterImage | undefined>;
}
