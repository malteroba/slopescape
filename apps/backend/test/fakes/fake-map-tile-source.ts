import type { MapTileSource } from '@/application/ports/map-tile-source';
import { BoundingBox } from '@/domain/bounding-box';
import { type MapTileId } from '@/domain/map-tile-id';
import { RasterImage } from '@/domain/raster-image';
import { TILE_SIZE } from '@/domain/web-mercator';

export type Rgba = readonly [number, number, number, number];

export const solidTile = (color: Rgba): RasterImage => {
    const image = RasterImage.blank(TILE_SIZE, TILE_SIZE);
    for (let i = 0; i < image.data.length; i += 4) image.data.set(color, i);
    return image;
};

/** Delivers solid-colour tiles; `hasTile` decides which tiles exist. */
export class FakeMapTileSource implements MapTileSource {
    readonly requests: MapTileId[] = [];
    /** Downloads end when it resolves. */
    prefetching: Promise<void> = Promise.resolve();
    hasTile: (tile: MapTileId) => boolean = () => true;

    constructor(
        readonly sourceId: string,
        private readonly color: Rgba,
        readonly coverage = BoundingBox.create(-180, -85, 180, 85),
        readonly maxZoom = 15,
        readonly attribution = `© ${sourceId}`,
        readonly attributionOnMap = true
    ) {}

    async prefetchTile(): Promise<void> {
        await this.prefetching;
    }

    async readTile(tile: MapTileId): Promise<RasterImage | undefined> {
        this.requests.push(tile);
        return this.hasTile(tile) ? solidTile(this.color) : undefined;
    }
}
