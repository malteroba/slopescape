import type { BoundingBox } from '@/domain/bounding-box';
import type { RasterImage } from '@/domain/raster-image';
import type { MapTileId } from '@/domain/web-mercator';

/** Raster tiles in the Web Mercator XYZ scheme (256 px), e.g. aerial imagery or a transparent overlay. */
export interface MapTileSource {
    readonly sourceId: string;
    readonly attribution: string;
    /** Area the source has imagery for; regions outside are not requested from this source. */
    readonly coverage: BoundingBox;
    readonly maxZoom: number;

    /**
     * Resolves to `undefined` if the source has no imagery for this tile (outside its real coverage); parts of a tile
     * without imagery (at the coverage border) are transparent.
     */
    readTile(tile: MapTileId): Promise<RasterImage | undefined>;
}
