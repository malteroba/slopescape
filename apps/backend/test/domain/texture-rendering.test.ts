import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { RasterImage } from '@/domain/raster-image';
import { compositeOver, reprojectToBox, stitchTiles, textureSizeFor } from '@/domain/texture-rendering';
import { TILE_SIZE, type TileRange, mapTileKey, tileRangeCovering, worldX, worldY } from '@/domain/web-mercator';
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
    it('makes pixels of a colour transparent within a tolerance and tells whether anything is left', () => {
        const image = solidTile([255, 255, 255, 255]);
        image.data.set([254, 253, 255, 255], 40);
        image.data.set([10, 20, 30, 255], 80);

        expect(image.clearColor([255, 255, 255], 2)).toBe(true);
        expect([...image.data.subarray(0, 4)]).toEqual([255, 255, 255, 0]);
        expect(image.data[43]).toBe(0);
        expect([...image.data.subarray(80, 84)]).toEqual([10, 20, 30, 255]);

        expect(solidTile([255, 255, 255, 255]).clearColor([255, 255, 255])).toBe(false);
    });

    it('validates the buffer size', () => {
        expect(() => new RasterImage(2, 2, new Uint8ClampedArray(3))).toThrow(RangeError);
    });
});
