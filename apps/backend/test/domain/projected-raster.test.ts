import { describe, expect, it } from 'vitest';
import { BoundingBox, type GeoPoint } from '@/domain/bounding-box';
import type { GridSpec } from '@/domain/grid-spec';
import { type ProjectedRaster, projectedExtent, resampleProjected } from '@/domain/projected-raster';
import type { Projection } from '@/domain/projections/laea-europe';

/** Plain scaling, 1 m per 0.001°, so expectations are easy to compute. */
const planar: Projection = { epsg: 0, forward: ({ lon, lat }: GeoPoint) => ({ x: lon * 1000, y: lat * 1000 }) };

/** 10 × 10 pixels of 1 m from (0, 10) south-east; value = 100 + x of the pixel centre. */
function raster(overrides: Partial<ProjectedRaster> = {}): ProjectedRaster {
    const width = 10;
    const values = Float32Array.from({ length: width * 10 }, (_, i) => 100 + (i % width) + 0.5);
    return { originX: 0, originY: 10, pixelSizeM: 1, width, height: 10, values, noData: -9999, ...overrides };
}

const target = (bbox: BoundingBox, width = 4, height = 4): GridSpec => ({ bbox, width, height });

describe('projectedExtent', () => {
    it('spans the projected boundary of the box', () => {
        expect(projectedExtent(BoundingBox.create(0.001, 0.002, 0.005, 0.009), planar)).toEqual({ minX: 1, minY: 2, maxX: 5, maxY: 9 });
    });
});

describe('resampleProjected', () => {
    it('samples bilinearly at the projected cell centres', () => {
        const bbox = BoundingBox.create(0.002, 0.002, 0.006, 0.006);

        const grid = resampleProjected([raster()], planar, target(bbox));

        // cell centres at x = 2.5, 3.5, 4.5, 5.5 m: linear in x
        expect(Array.from(grid!.values.slice(0, 4))).toEqual([102.5, 103.5, 104.5, 105.5]);
        expect(grid!.spec).toEqual(target(bbox));
    });

    it('uses the edge pixels between the outermost pixel centres and the raster edge', () => {
        const grid = resampleProjected([raster()], planar, target(BoundingBox.create(0, 0, 0.0004, 0.0004), 2, 2));

        expect(grid!.values[0]).toBe(100.5);
    });

    it('returns undefined if a sample lies outside every raster', () => {
        expect(resampleProjected([raster()], planar, target(BoundingBox.create(0.005, 0.005, 0.012, 0.009)))).toBeUndefined();
    });

    it('returns undefined if a sample touches NoData', () => {
        const values = raster().values.slice();
        values[5 * 10 + 5] = -9999;

        expect(resampleProjected([raster({ values })], planar, target(BoundingBox.create(0.002, 0.002, 0.008, 0.008)))).toBeUndefined();
    });

    it('takes each sample from the first raster that has data there, e.g. across a tile border', () => {
        const east = raster({ originX: 10, values: raster().values.map((v) => v + 10) });

        const grid = resampleProjected([raster(), east], planar, target(BoundingBox.create(0.006, 0.002, 0.014, 0.006)));

        // x = 7, 9, 11, 13 m: continuous over the border at 10 m
        expect(Array.from(grid!.values.slice(0, 4))).toEqual([107, 109, 111, 113]);
    });
});
