import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { ExtentBuilder, extentAround, metresPerDegreeLat, metresPerDegreeLon } from '@/domain/geo-extent';
import { deriveRegionBox, withConnectedRegions } from '@/domain/region-box';
import { RegionLimits } from '@/domain/region-limits';

const limits = new RegionLimits(400);

describe('deriveRegionBox', () => {
    it('adds the margin around a small extent', () => {
        const extent = { minLon: 9.855, minLat: 47.268, maxLon: 9.908, maxLat: 47.347 };
        const { bbox, isExcerpt } = deriveRegionBox({ extent }, { lon: 9.88, lat: 47.3 }, limits, 1000);
        expect(isExcerpt).toBe(false);
        expect(bbox.minLat).toBeCloseTo(47.268 - 1000 / metresPerDegreeLat(), 6);
        expect(bbox.maxLon).toBeCloseTo(9.908 + 1000 / metresPerDegreeLon(47.3075), 6);
    });

    it('cuts an excerpt within the area limit around the anchor', () => {
        // ≈ 80 km × 70 km, like Dolomiti Superski.
        const extent = { minLon: 11.3, minLat: 46.2, maxLon: 12.35, maxLat: 46.83 };
        const anchor = { lon: 11.8, lat: 46.5 };
        const { bbox, isExcerpt } = deriveRegionBox({ extent }, anchor, limits);
        expect(isExcerpt).toBe(true);
        expect(bbox.areaKm2()).toBeLessThanOrEqual(400);
        expect(bbox.areaKm2()).toBeGreaterThan(390);
        expect(bbox.center().lon).toBeCloseTo(anchor.lon, 6);
        expect(bbox.center().lat).toBeCloseTo(anchor.lat, 6);
    });

    it('uses the core extent if only that fits', () => {
        const extent = { minLon: 10, minLat: 47, maxLon: 10.5, maxLat: 47.5 };
        const core = { minLon: 10.1, minLat: 47.1, maxLon: 10.12, maxLat: 47.12 };
        const { bbox, isExcerpt } = deriveRegionBox({ extent, core }, { lon: 10.11, lat: 47.11 }, limits, 1000);
        expect(isExcerpt).toBe(true);
        expect(bbox.minLat).toBeCloseTo(47.1 - 1000 / metresPerDegreeLat(), 6);
        expect(bbox.areaKm2()).toBeLessThan(20);
    });

    describe('if only the core fits', () => {
        const extent = { minLon: 10, minLat: 47, maxLon: 10.5, maxLat: 47.5 };
        const core = { minLon: 10.1, minLat: 47.1, maxLon: 10.12, maxLat: 47.12 };
        const anchor = { lon: 10.11, lat: 47.11 };

        it('is no excerpt if all lifts and downhill runs are inside (FR-SEARCH-005)', () => {
            const downhill = { ...core, maxLon: 10.125 };
            const { bbox, isExcerpt } = deriveRegionBox({ extent, core, downhill }, anchor, limits, 1000);
            expect(isExcerpt).toBe(false);
            expect(bbox).toEqual(deriveRegionBox({ extent, core }, anchor, limits, 1000).bbox);
        });

        it('is an excerpt if a downhill run is cut off', () => {
            const downhill = { ...core, maxLon: 10.2 };
            expect(deriveRegionBox({ extent, core, downhill }, anchor, limits, 1000).isExcerpt).toBe(true);
        });
    });

    it('cuts around the anchor if the core is too large as well', () => {
        const extent = { minLon: 11.3, minLat: 46.2, maxLon: 12.35, maxLat: 46.83 };
        const { bbox, isExcerpt } = deriveRegionBox({ extent, core: extent }, { lon: 11.8, lat: 46.5 }, limits);
        expect(isExcerpt).toBe(true);
        expect(bbox.areaKm2()).toBeGreaterThan(390);
    });

    it('caps the aspect ratio of an excerpt at 2:1', () => {
        const extent = { minLon: 10, minLat: 47, maxLon: 12, maxLat: 47.05 };
        const { bbox } = deriveRegionBox({ extent }, { lon: 11, lat: 47.025 }, limits);
        const widthM = bbox.widthDeg * metresPerDegreeLon(47.025);
        const heightM = bbox.heightDeg * metresPerDegreeLat();
        expect(widthM / heightM).toBeCloseTo(2, 1);
    });

    it('cuts a strip that is too long although its area fits', () => {
        const extent = { minLon: 10, minLat: 47, maxLon: 11, maxLat: 47.001 };
        const { bbox, isExcerpt } = deriveRegionBox({ extent }, { lon: 10.5, lat: 47 }, limits);
        expect(isExcerpt).toBe(true);
        expect(() => limits.assertWithinLimits(bbox)).not.toThrow();
    });

    it('accepts a point extent', () => {
        const { bbox, isExcerpt } = deriveRegionBox(
            { extent: { minLon: 10, minLat: 47, maxLon: 10, maxLat: 47 } },
            { lon: 10, lat: 47 },
            limits,
            1000
        );
        expect(isExcerpt).toBe(false);
        expect(bbox.areaKm2()).toBeCloseTo(4, 1);
    });
});

describe('withConnectedRegions (ADR-0035)', () => {
    const own = BoundingBox.create(10, 47, 10.05, 47.05);
    const near = BoundingBox.create(10.04, 47, 10.08, 47.05);
    const far = BoundingBox.create(10.2, 47, 10.5, 47.2);

    it('grows by the connected regions that fit, the nearest first', () => {
        expect(withConnectedRegions(own, [far, near], new RegionLimits(100))).toEqual(BoundingBox.create(10, 47, 10.08, 47.05));
    });

    it('stays as it is if none fits', () => {
        expect(withConnectedRegions(own, [far], new RegionLimits(100))).toBe(own);
    });
});

describe('geo extents', () => {
    it('builds the extent and centroid of points', () => {
        const builder = new ExtentBuilder();
        expect(builder.extent()).toBeUndefined();
        builder.add({ lon: 1, lat: 2 });
        builder.add({ lon: 3, lat: 6 });
        expect(builder.extent()).toEqual({ minLon: 1, minLat: 2, maxLon: 3, maxLat: 6 });
        expect(builder.centroid()).toEqual({ lon: 2, lat: 4 });
    });

    it('covers a rotated rectangle', () => {
        const straight = extentAround({ lon: 10, lat: 47 }, 2000, 1000);
        const rotated = extentAround({ lon: 10, lat: 47 }, 2000, 1000, 90);
        expect((straight.maxLat - straight.minLat) * metresPerDegreeLat()).toBeCloseTo(1000, 0);
        expect((rotated.maxLat - rotated.minLat) * metresPerDegreeLat()).toBeCloseTo(2000, 0);
    });
});
