import type { BaseMapSource, EncodedTile } from '@/application/ports/base-map-source';
import { MapTileNotFoundError } from '@/domain/errors';
import { type MapTileId } from '@/domain/map-tile-id';
import { tileExists } from '@/domain/web-mercator';

/** An image of the map behind the ski areas (FR-SEARCH-017, ADR-0039). */
export class GetBaseMapTileUseCase {
    constructor(private readonly source: BaseMapSource) {}

    async execute(tile: MapTileId): Promise<EncodedTile> {
        const image = tileExists(tile, this.source.maxZoom) ? await this.source.readEncodedTile(tile) : undefined;
        if (!image) throw new MapTileNotFoundError(tile);
        return image;
    }
}
