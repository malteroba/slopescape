import type { BoundingBox } from './bounding-box';
import { type MapTileId, mapTileKey } from './map-tile-id';
import { RasterImage } from './raster-image';
import { TILE_SIZE, type TileRange, pixelExtent, worldX, worldY } from './web-mercator';

export interface TextureSize {
    width: number;
    height: number;
}

/** Output size for `bbox` at zoom `z`: native tile resolution, scaled down to `maxSize` on the longer side. */
export function textureSizeFor(bbox: BoundingBox, z: number, maxSize: number): TextureSize {
    const { width, height } = pixelExtent(bbox, z);
    const scale = Math.min(1, maxSize / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Joins the tiles of `range` into one image; missing tiles stay transparent. */
export function stitchTiles(range: TileRange, tiles: ReadonlyMap<string, RasterImage>): RasterImage {
    const cols = range.maxX - range.minX + 1;
    const rows = range.maxY - range.minY + 1;
    const mosaic = RasterImage.blank(cols * TILE_SIZE, rows * TILE_SIZE);
    const rowBytes = TILE_SIZE * 4;
    for (let ty = 0; ty < rows; ty++) {
        for (let tx = 0; tx < cols; tx++) {
            const tile: MapTileId = { z: range.z, x: range.minX + tx, y: range.minY + ty };
            const image = tiles.get(mapTileKey(tile));
            if (!image) {
                continue;
            }
            if (image.width !== TILE_SIZE || image.height !== TILE_SIZE) {
                throw new RangeError(`Tile ${mapTileKey(tile)} is ${image.width}×${image.height}, expected ${TILE_SIZE}²`);
            }
            for (let row = 0; row < TILE_SIZE; row++) {
                const target = ((ty * TILE_SIZE + row) * mosaic.width + tx * TILE_SIZE) * 4;
                mosaic.data.set(image.data.subarray(row * rowBytes, (row + 1) * rowBytes), target);
            }
        }
    }
    return mosaic;
}

/**
 * Resamples a Web Mercator mosaic (covering `range`) to an equirectangular image that exactly covers
 * `bbox`: columns are linear in longitude, rows linear in latitude, pixel centres at (i + 0.5) / size.
 * Bilinear interpolation on premultiplied alpha, so transparent pixels do not darken edges.
 */
export function reprojectToBox(mosaic: RasterImage, range: TileRange, bbox: BoundingBox, size: TextureSize): RasterImage {
    const out = RasterImage.blank(size.width, size.height);
    const originX = range.minX * TILE_SIZE;
    const originY = range.minY * TILE_SIZE;
    const src = mosaic.data;
    const maxCol = mosaic.width - 1;
    const maxRow = mosaic.height - 1;
    const clamp = (v: number, max: number): number => (v < 0 ? 0 : v > max ? max : v);

    const xs = new Float64Array(size.width);
    for (let col = 0; col < size.width; col++) {
        const lon = bbox.minLon + ((col + 0.5) / size.width) * bbox.widthDeg;
        xs[col] = worldX(lon, range.z) - originX - 0.5;
    }

    for (let row = 0; row < size.height; row++) {
        const lat = bbox.maxLat - ((row + 0.5) / size.height) * bbox.heightDeg;
        const y = worldY(lat, range.z) - originY - 0.5;
        const y0 = Math.floor(y);
        const fy = y - y0;
        const r0 = clamp(y0, maxRow) * mosaic.width;
        const r1 = clamp(y0 + 1, maxRow) * mosaic.width;
        for (let col = 0; col < size.width; col++) {
            const x = xs[col]!;
            const x0 = Math.floor(x);
            const fx = x - x0;
            const c0 = clamp(x0, maxCol);
            const c1 = clamp(x0 + 1, maxCol);
            const i00 = (r0 + c0) * 4;
            const i01 = (r0 + c1) * 4;
            const i10 = (r1 + c0) * 4;
            const i11 = (r1 + c1) * 4;
            const w00 = (1 - fx) * (1 - fy) * src[i00 + 3]!;
            const w01 = fx * (1 - fy) * src[i01 + 3]!;
            const w10 = (1 - fx) * fy * src[i10 + 3]!;
            const w11 = fx * fy * src[i11 + 3]!;
            const a = w00 + w01 + w10 + w11;
            const o = (row * size.width + col) * 4;
            if (a > 0) {
                for (let ch = 0; ch < 3; ch++) {
                    out.data[o + ch] = (src[i00 + ch]! * w00 + src[i01 + ch]! * w01 + src[i10 + ch]! * w10 + src[i11 + ch]! * w11) / a;
                }
                out.data[o + 3] = a;
            }
        }
    }
    return out;
}

/** True if no pixel of `image` is (partly) transparent. */
export function isOpaque(image: RasterImage): boolean {
    const d = image.data;
    for (let i = 3; i < d.length; i += 4) {
        if (d[i]! < 255) {
            return false;
        }
    }
    return true;
}

/**
 * True if every pixel of `image` (which exactly covers `bbox`, pixel centres at `(i + 0.5) / size`) whose centre lies in
 * `area` is opaque, also when no pixel centre lies there.
 */
export function isOpaqueWithin(image: RasterImage, bbox: BoundingBox, area: BoundingBox): boolean {
    const { width, height, data } = image;
    const firstCol = Math.max(0, Math.ceil(((area.minLon - bbox.minLon) / bbox.widthDeg) * width - 0.5));
    const lastCol = Math.min(width - 1, Math.floor(((area.maxLon - bbox.minLon) / bbox.widthDeg) * width - 0.5));
    const firstRow = Math.max(0, Math.ceil(((bbox.maxLat - area.maxLat) / bbox.heightDeg) * height - 0.5));
    const lastRow = Math.min(height - 1, Math.floor(((bbox.maxLat - area.minLat) / bbox.heightDeg) * height - 0.5));
    for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
            if (data[(row * width + col) * 4 + 3]! < 255) {
                return false;
            }
        }
    }
    return true;
}

/** Alpha-composites `overlay` over `base` ("source over"); both must have the same size. */
export function compositeOver(base: RasterImage, overlay: RasterImage): RasterImage {
    if (base.width !== overlay.width || base.height !== overlay.height) {
        throw new RangeError('Images must have the same size');
    }
    const out = RasterImage.blank(base.width, base.height);
    const b = base.data;
    const o = overlay.data;
    for (let i = 0; i < b.length; i += 4) {
        const oa = o[i + 3]! / 255;
        const ba = (b[i + 3]! / 255) * (1 - oa);
        const a = oa + ba;
        if (a === 0) {
            continue;
        }
        out.data[i] = (o[i]! * oa + b[i]! * ba) / a;
        out.data[i + 1] = (o[i + 1]! * oa + b[i + 1]! * ba) / a;
        out.data[i + 2] = (o[i + 2]! * oa + b[i + 2]! * ba) / a;
        out.data[i + 3] = a * 255;
    }
    return out;
}
