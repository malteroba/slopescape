import type { MapTileId } from '@/domain/web-mercator';

/** An encoded image as the provider delivers it. */
export interface EncodedTile {
    readonly bytes: Uint8Array;
    readonly contentType: string;
}

/** Map images in the Web Mercator XYZ scheme (256 px) that are shown as they are, e.g. the map of ski areas (FR-SEARCH-017). */
export interface BaseMapSource {
    readonly attribution: string;
    readonly maxZoom: number;
    /** The provider's address of an image, with `{z}`, `{x}` and `{y}`. */
    readonly urlTemplate: string;

    /** Resolves to `undefined` if the source has no image for this tile. */
    readEncodedTile(tile: MapTileId): Promise<EncodedTile | undefined>;
}
