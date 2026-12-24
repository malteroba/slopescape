/** A tile of the Web Mercator (XYZ) scheme. */
export interface MapTileId {
    z: number;
    x: number;
    y: number;
}

export const mapTileKey = (tile: MapTileId): string => `${tile.z}/${tile.x}/${tile.y}`;
