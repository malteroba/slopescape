import type { BoundingBox } from '@/domain/bounding-box';
import type { MapTileId } from '@/domain/map-tile-id';
import type { RasterImage } from '@/domain/raster-image';

/** Raster tiles in the Web Mercator XYZ scheme (256 px), e.g. aerial imagery. */
export interface MapTileSource {
    readonly sourceId: string;
    readonly attribution: string;
    /** The terms ask for the attribution on the map itself; otherwise the About dialog is enough (FR-ATTR-001). */
    readonly attributionOnMap: boolean;
    /** Area the source has imagery for; regions outside are not requested from this source. */
    readonly coverage: BoundingBox;
    readonly maxZoom: number;

    /**
     * Loads the tile into the cache, so that `readTile` need not wait for the provider. Rejects without a download once
     * `signal` aborts.
     */
    prefetchTile(tile: MapTileId, signal?: AbortSignal): Promise<void>;

    /**
     * Resolves to `undefined` if the source has no imagery for this tile (outside its real coverage); parts of a tile
     * without imagery (at the coverage border) are transparent.
     */
    readTile(tile: MapTileId): Promise<RasterImage | undefined>;
}
