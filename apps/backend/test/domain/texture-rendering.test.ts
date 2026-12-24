import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { mapTileKey } from '@/domain/map-tile-id';
import { RasterImage } from '@/domain/raster-image';
import { compositeOver, reprojectToBox, stitchTiles, textureSizeFor } from '@/domain/texture-rendering';
import { TILE_SIZE, type TileRange, tileRangeCovering, worldX, worldY } from '@/domain/web-mercator';
import { type Rgba, solidTile } from '~/fakes/fake-map-tile-source';

const RED: Rgba = [255, 0, 0, 255];
const BLUE: Rgba = [0, 0, 255, 255];

const pixel = (image: RasterImage, col: number, row: number): number[] => {
    const i = (row * image.width + col) * 4;
    return [...image.data.subarray(i, i + 4)];
};

/** Mosaic over `range` painted by a predicate on global pixel coordinates. */
const paintedMosaic = (range: TileRange, isRed: (wx: number, wy: number) => boolean): RasterImage => {
    const mosaic = RasterImage.blank((range.maxX - range.minX + 1) * TILE_SIZE, (range.maxY - range.minY + 1) * TILE_SIZE);
    for (let row = 0; row < mosaic.height; row++) {
        for (let col = 0; col < mosaic.width; col++) {
            const wx = range.minX * TILE_SIZE + col + 0.5;
            const wy = range.minY * TILE_SIZE + row + 0.5;
            mosaic.data.set(isRed(wx, wy) ? RED : BLUE, (row * mosaic.width + col) * 4);
        }
    }
    return mosaic;
};

describe('stitchTiles', () => {
    const range: TileRange = { z: 3, minX: 2, maxX: 3, minY: 4, maxY: 4 };

    it('places tiles side by side and leaves missing tiles transparent', () => {
        const mosaic = stitchTiles(range, new Map([[mapTileKey({ z: 3, x: 3, y: 4 }), solidTile(RED)]]));

        expect(mosaic.width).toBe(512);
        expect(mosaic.height).toBe(256);
        expect(pixel(mosaic, 255, 100)).toEqual([0, 0, 0, 0]);
        expect(pixel(mosaic, 256, 100)).toEqual([...RED]);
    });

    it('rejects tiles that are not 256²', () => {
        const tiles = new Map([[mapTileKey({ z: 3, x: 2, y: 4 }), RasterImage.blank(512, 512)]]);

        expect(() => stitchTiles(range, tiles)).toThrow(RangeError);
    });
});

describe('reprojectToBox', () => {
    const bbox = BoundingBox.create(9.835, 47.255, 9.935, 47.36);
    const z = 12;
    const range = tileRangeCovering(bbox, z);
    const size = { width: 100, height: 210 };

    it('maps columns linearly in longitude', () => {
        const splitLon = 9.86;
        const out = reprojectToBox(
            paintedMosaic(range, (wx) => wx < worldX(splitLon, z)),
            range,
            bbox,
            size
        );
        const lonOf = (col: number): number => bbox.minLon + ((col + 0.5) / size.width) * bbox.widthDeg;

        for (let col = 0; col < size.width; col++) {
            const distance = Math.abs(worldX(lonOf(col), z) - worldX(splitLon, z));
            if (distance > 1) {
                expect(pixel(out, col, 50)).toEqual(lonOf(col) < splitLon ? [...RED] : [...BLUE]);
            }
        }
    });

    it('maps rows linearly in latitude (north up)', () => {
        const splitLat = 47.3;
        const out = reprojectToBox(
            paintedMosaic(range, (_wx, wy) => wy < worldY(splitLat, z)),
            range,
            bbox,
            size
        );
        const latOf = (row: number): number => bbox.maxLat - ((row + 0.5) / size.height) * bbox.heightDeg;

        for (let row = 0; row < size.height; row++) {
            const distance = Math.abs(worldY(latOf(row), z) - worldY(splitLat, z));
            if (distance > 1) {
                expect(pixel(out, 50, row)).toEqual(latOf(row) > splitLat ? [...RED] : [...BLUE]);
            }
        }
    });

    it('does not darken colours next to transparent areas', () => {
        const mosaic = paintedMosaic(range, (wx) => wx < worldX(9.86, z));
        for (let i = 0; i < mosaic.data.length; i += 4) {
            if (mosaic.data[i] === 0) mosaic.data.fill(0, i, i + 4);
        }
        const out = reprojectToBox(mosaic, range, bbox, size);

        for (let col = 0; col < size.width; col++) {
            const [r, g, b, a] = pixel(out, col, 50);
            if (a! > 0) expect([r, g, b]).toEqual([255, 0, 0]);
        }
    });
});

describe('textureSizeFor', () => {
    const bbox = BoundingBox.create(9.835, 47.255, 9.935, 47.36);

    it('uses native resolution when it fits and scales down otherwise', () => {
        expect(textureSizeFor(bbox, 15, 4096)).toEqual({ width: 2330, height: 3608 });
        expect(textureSizeFor(bbox, 15, 1024)).toEqual({ width: 661, height: 1024 });
    });
});

describe('compositeOver', () => {
    it('blends the overlay by its alpha', () => {
        const base = solidTile(BLUE);
        const overlay = solidTile([255, 0, 0, 0]);
        overlay.data.set([255, 0, 0, 255], 0);
        overlay.data.set([255, 0, 0, 128], 4);

        const out = compositeOver(base, overlay);

        expect(pixel(out, 0, 0)).toEqual([255, 0, 0, 255]);
        expect(pixel(out, 1, 0)).toEqual([128, 0, 127, 255]);
        expect(pixel(out, 2, 0)).toEqual([...BLUE]);
    });

    it('rejects images of different sizes', () => {
        expect(() => compositeOver(RasterImage.blank(2, 2), RasterImage.blank(3, 2))).toThrow(RangeError);
    });
});

describe('RasterImage', () => {
    const alpha = (image: RasterImage, x: number, y: number): number => image.data[(y * 256 + x) * 4 + 3]!;
    /** Photo-coloured tile whose columns from `from` on are white. */
    const whiteFrom = (from: number): RasterImage => {
        const image = solidTile([10, 20, 30, 255]);
        for (let y = 0; y < 256; y++) for (let x = from; x < 256; x++) image.data.set([255, 254, 253, 255], (y * 256 + x) * 4);
        return image;
    };

    it('clears areas of a colour at the edge within a tolerance and tells whether anything is left', () => {
        const image = whiteFrom(200);

        expect(image.clearColor([255, 255, 255], { tolerance: 2 })).toBe(true);
        expect([alpha(image, 200, 10), alpha(image, 255, 255), alpha(image, 199, 10)]).toEqual([0, 0, 255]);

        expect(solidTile([255, 255, 255, 255]).clearColor([255, 255, 255])).toBe(false);
    });

    it('keeps small areas and areas inside the photo, e.g. snow', () => {
        const image = whiteFrom(250);
        for (let y = 100; y < 160; y++) for (let x = 100; x < 160; x++) image.data.set([255, 255, 255, 255], (y * 256 + x) * 4);

        expect(image.clearColor([255, 255, 255], { tolerance: 2, minArea: 2000 })).toBe(true);

        expect([alpha(image, 252, 0), alpha(image, 120, 120)]).toEqual([255, 255]);
    });

    it('also clears the pixels around cleared areas when asked to grow', () => {
        const image = whiteFrom(200);

        image.clearColor([255, 255, 255], { grow: 2, tolerance: 2 });

        expect([alpha(image, 198, 50), alpha(image, 197, 50)]).toEqual([0, 255]);
    });

    it('validates the buffer size', () => {
        expect(() => new RasterImage(2, 2, new Uint8ClampedArray(3))).toThrow(RangeError);
    });
});
