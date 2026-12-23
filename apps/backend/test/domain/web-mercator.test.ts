import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import {
    chooseZoom,
    mapTileKey,
    pixelExtent,
    tileBounds,
    tileExists,
    tileRangeCovering,
    tileRangeTouching,
    tilesIn,
    worldX,
    worldY,
} from '@/domain/web-mercator';

const DAMUELS = BoundingBox.create(9.835, 47.255, 9.935, 47.36);

describe('web mercator', () => {
    it('knows which tiles exist', () => {
        expect(tileExists({ z: 2, x: 3, y: 0 }, 2)).toBe(true);
        expect(tileExists({ z: 2, x: 4, y: 0 }, 2)).toBe(false);
        expect(tileExists({ z: 2, x: 0, y: -1 }, 2)).toBe(false);
        expect(tileExists({ z: 3, x: 0, y: 0 }, 2)).toBe(false);
    });

    it('maps lon/lat to global pixels', () => {
        expect(worldX(-180, 0)).toBe(0);
        expect(worldX(0, 0)).toBe(128);
        expect(worldX(180, 1)).toBe(512);
        expect(worldY(0, 0)).toBeCloseTo(128, 9);
        expect(worldY(85.0511287798, 0)).toBeCloseTo(0, 6);
        expect(worldY(90, 0)).toBeCloseTo(0, 6);
        expect(worldY(-90, 2)).toBeCloseTo(1024, 6);
    });

    it('matches the standard XYZ tile scheme', () => {
        const range = tileRangeCovering(DAMUELS, 15);
        const tileX = (lon: number): number => Math.floor(((lon + 180) / 360) * 2 ** 15);
        const lat = (47.36 * Math.PI) / 180;
        const tileY = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * 2 ** 15);

        expect(range).toMatchObject({ z: 15, minX: tileX(9.835), maxX: tileX(9.935), minY: tileY });
        expect(tilesIn(range)).toHaveLength((range.maxX - range.minX + 1) * (range.maxY - range.minY + 1));
        expect(mapTileKey({ z: 15, x: 1, y: 2 })).toBe('15/1/2');
    });

    it('does not include a neighbouring tile when the box ends exactly on a tile edge', () => {
        const range = tileRangeCovering(BoundingBox.create(0, 0, 90, 40), 2);

        expect(range.minX).toBe(2);
        expect(range.maxX).toBe(2);
    });

    it('chooses the highest zoom that fits into maxSize', () => {
        const z = chooseZoom(DAMUELS, 4096, 19);

        expect(z).toBe(15);
        expect(Math.max(...Object.values(pixelExtent(DAMUELS, z)))).toBeLessThanOrEqual(4096);
        expect(Math.max(...Object.values(pixelExtent(DAMUELS, z + 1)))).toBeGreaterThan(4096);
        expect(chooseZoom(DAMUELS, 4096, 12)).toBe(12);
        expect(chooseZoom(DAMUELS, 1, 19, 10)).toBe(10);
    });
});

describe('tileBounds', () => {
    it('returns the WGS84 extent of a tile', () => {
        const bounds = tileBounds({ z: 12, x: 2160, y: 1436 });

        expect(bounds.minLon).toBeCloseTo(9.84375, 9);
        expect(bounds.maxLon).toBeCloseTo(9.931640625, 9);
        expect(bounds.minLat).toBeCloseTo(47.2195681, 6);
        expect(bounds.maxLat).toBeCloseTo(47.279229, 6);
    });

    it('is the inverse of tileRangeCovering', () => {
        const tile = { z: 12, x: 2160, y: 1436 };
        const bounds = tileBounds(tile);
        const inner = BoundingBox.create(bounds.minLon + 1e-6, bounds.minLat + 1e-6, bounds.maxLon - 1e-6, bounds.maxLat - 1e-6);

        expect(tilesIn(tileRangeCovering(inner, 12))).toEqual([tile]);
    });
});

describe('tileRangeTouching', () => {
    it('accepts a point', () => {
        expect(tilesIn(tileRangeTouching({ minLon: 9.85, minLat: 47.25, maxLon: 9.85, maxLat: 47.25 }, 12))).toEqual([
            { z: 12, x: 2160, y: 1436 },
        ]);
    });

    it('includes both tiles for an extent on a tile edge', () => {
        const edge = tileBounds({ z: 12, x: 2160, y: 1436 }).maxLon;

        expect(tilesIn(tileRangeTouching({ minLon: edge, minLat: 47.25, maxLon: edge, maxLat: 47.25 }, 12)).map((t) => t.x)).toEqual([
            2161,
        ]);
        expect(tilesIn(tileRangeTouching({ minLon: edge - 0.01, minLat: 47.25, maxLon: edge, maxLat: 47.25 }, 12)).map((t) => t.x)).toEqual(
            [2160, 2161]
        );
    });
});
