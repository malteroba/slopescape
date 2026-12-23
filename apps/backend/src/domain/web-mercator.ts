import { BoundingBox } from './bounding-box';
import type { GeoExtent } from './geo-extent';

/** Edge length of a Web Mercator (XYZ) tile in pixels. */
export const TILE_SIZE = 256;
const MAX_LATITUDE = 85.0511287798;

export interface MapTileId {
    z: number;
    x: number;
    y: number;
}

/** Inclusive range of tiles at zoom `z`. */
export interface TileRange {
    z: number;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export interface PixelExtent {
    width: number;
    height: number;
}

/** Global pixel x coordinate of `lon` at zoom `z` (0 = antimeridian west). */
export function worldX(lon: number, z: number): number {
    return ((lon + 180) / 360) * TILE_SIZE * 2 ** z;
}

/** Global pixel y coordinate of `lat` at zoom `z` (0 = north edge of the Mercator square). */
export function worldY(lat: number, z: number): number {
    const sin = Math.sin((Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat)) * Math.PI) / 180);
    return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE_SIZE * 2 ** z;
}

/** Size of `bbox` in Web Mercator pixels at zoom `z`. */
export function pixelExtent(bbox: BoundingBox, z: number): PixelExtent {
    return {
        width: worldX(bbox.maxLon, z) - worldX(bbox.minLon, z),
        height: worldY(bbox.minLat, z) - worldY(bbox.maxLat, z),
    };
}

/**
 * Highest zoom level (≤ `maxZoom`) at which `bbox` fits into `maxSize` pixels on its longer side,
 * so the texture uses the source's native resolution without downloading more tiles than needed.
 */
export function chooseZoom(bbox: BoundingBox, maxSize: number, maxZoom: number, minZoom = 0): number {
    for (let z = maxZoom; z > minZoom; z--) {
        const { width, height } = pixelExtent(bbox, z);
        if (Math.max(width, height) <= maxSize) {
            return z;
        }
    }
    return minZoom;
}

export function tileRangeCovering(bbox: BoundingBox, z: number): TileRange {
    const last = 2 ** z - 1;
    const tile = (pixel: number): number => Math.min(last, Math.max(0, Math.floor(pixel / TILE_SIZE)));
    const eps = 1e-9;
    return {
        z,
        minX: tile(worldX(bbox.minLon, z)),
        maxX: tile(worldX(bbox.maxLon, z) - eps),
        minY: tile(worldY(bbox.maxLat, z)),
        maxY: tile(worldY(bbox.minLat, z) - eps),
    };
}

/**
 * Tiles at zoom `z` an extent touches; unlike `tileRangeCovering` the extent may be a point, and an
 * extent that ends on a tile edge includes the tile beyond it.
 */
export function tileRangeTouching(extent: GeoExtent, z: number): TileRange {
    const last = 2 ** z - 1;
    const tile = (pixel: number): number => Math.min(last, Math.max(0, Math.floor(pixel / TILE_SIZE)));
    return {
        z,
        minX: tile(worldX(extent.minLon, z)),
        maxX: tile(worldX(extent.maxLon, z)),
        minY: tile(worldY(extent.maxLat, z)),
        maxY: tile(worldY(extent.minLat, z)),
    };
}

export function tilesIn(range: TileRange): MapTileId[] {
    const tiles: MapTileId[] = [];
    for (let y = range.minY; y <= range.maxY; y++) {
        for (let x = range.minX; x <= range.maxX; x++) {
            tiles.push({ z: range.z, x, y });
        }
    }
    return tiles;
}

export const mapTileKey = (tile: MapTileId): string => `${tile.z}/${tile.x}/${tile.y}`;

/** True if the tile is part of the XYZ scheme down to `maxZoom`. */
export const tileExists = ({ z, x, y }: MapTileId, maxZoom: number): boolean =>
    [z, x, y].every((value) => Number.isInteger(value) && value >= 0) && z <= maxZoom && x < 2 ** z && y < 2 ** z;

/** Longitude of the west edge of tile column `x` at zoom `z`. */
const tileLon = (x: number, z: number): number => (x / 2 ** z) * 360 - 180;

/** Latitude of the north edge of tile row `y` at zoom `z` (inverse of the Mercator projection). */
const tileLat = (y: number, z: number): number => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

/** WGS84 extent of a tile. */
export function tileBounds(tile: MapTileId): BoundingBox {
    return BoundingBox.create(tileLon(tile.x, tile.z), tileLat(tile.y + 1, tile.z), tileLon(tile.x + 1, tile.z), tileLat(tile.y, tile.z));
}
