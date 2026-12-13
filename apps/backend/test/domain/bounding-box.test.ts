import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { InvalidBoundingBoxError, RegionTooLargeError } from '@/domain/errors';
import { computeTargetGridSpec, samplePosition } from '@/domain/grid-spec';
import { RegionLimits } from '@/domain/region-limits';

const damuels = (): BoundingBox => BoundingBox.create(9.835, 47.255, 9.935, 47.36);

describe('BoundingBox', () => {
    it('intersects overlapping boxes', () => {
        const part = damuels().intersection(BoundingBox.create(9.9, 47, 10.5, 47.3));

        expect(part).toEqual(BoundingBox.create(9.9, 47.255, 9.935, 47.3));
    });

    it('returns no intersection for boxes that only touch', () => {
        expect(BoundingBox.create(9, 47, 10, 48).intersection(BoundingBox.create(10, 47, 11, 48))).toBeUndefined();
    });

    it('contains points on its edges', () => {
        expect(damuels().contains({ lon: 9.835, lat: 47.3 })).toBe(true);
        expect(damuels().contains({ lon: 9.834, lat: 47.3 })).toBe(false);
    });

    it('contains boxes that lie completely inside', () => {
        const austria = BoundingBox.create(9.53, 46.37, 17.17, 49.02);

        expect(austria.containsBox(damuels())).toBe(true);
        expect(austria.containsBox(austria)).toBe(true);
        expect(austria.containsBox(BoundingBox.create(9.4, 47, 9.6, 47.1))).toBe(false);
    });

    it('derives the bounds of a DEM tile', () => {
        expect(new DemTileId(47, 9).bounds()).toEqual(BoundingBox.create(9, 47, 10, 48));
    });

    it.each([
        [10, 47, 9, 48],
        [9, 48, 10, 47],
        [-181, 47, 10, 48],
        [9, 47, 10, 91],
        [Number.NaN, 47, 10, 48],
    ])('rejects invalid box %#', (minLon, minLat, maxLon, maxLat) => {
        expect(() => BoundingBox.create(minLon, minLat, maxLon, maxLat)).toThrow(InvalidBoundingBoxError);
    });

    it('computes centre and approximate area', () => {
        const bbox = damuels();

        expect(bbox.center().lon).toBeCloseTo(9.885);
        expect(bbox.center().lat).toBeCloseTo(47.3075);
        expect(bbox.areaKm2()).toBeGreaterThan(87);
        expect(bbox.areaKm2()).toBeLessThan(89);
    });
});

describe('RegionLimits', () => {
    it('rejects regions above the area limit', () => {
        expect(() => new RegionLimits(50).assertWithinLimits(damuels())).toThrow(RegionTooLargeError);
        expect(() => new RegionLimits(400).assertWithinLimits(damuels())).not.toThrow();
    });
});

describe('DemTileId.coveringBox', () => {
    it('returns a single tile for a box inside one degree cell', () => {
        expect(DemTileId.coveringBox(damuels())).toEqual([new DemTileId(47, 9)]);
    });

    it('returns all tiles for a box spanning cell borders', () => {
        const tiles = DemTileId.coveringBox(BoundingBox.create(9.9, 46.9, 10.1, 47.1));

        expect(tiles).toHaveLength(4);
    });
});

describe('computeTargetGridSpec', () => {
    it('caps the longer axis and preserves aspect ratio', () => {
        const spec = computeTargetGridSpec(damuels(), { arcSec: 1 }, new RegionLimits(400, 256));

        expect(spec.height).toBe(256);
        expect(spec.width).toBe(Math.round(360 * (256 / 378)));
    });

    it('honours a smaller requested maxSize', () => {
        expect(computeTargetGridSpec(damuels(), { arcSec: 1 }, new RegionLimits(), 64).height).toBe(64);
    });

    it('converts a metric resolution at the mid latitude', () => {
        // 0.1° × 0.1° at 60° N: ≈ 5.56 km × 11.12 km
        const spec = computeTargetGridSpec(BoundingBox.create(10, 59.95, 10.1, 60.05), { metres: 100 }, new RegionLimits());

        expect([spec.width, spec.height]).toEqual([56, 112]);
    });

    it('places samples at cell centres with row 0 at the north edge', () => {
        const spec = { bbox: BoundingBox.create(0, 0, 2, 2), width: 2, height: 2 };

        expect(samplePosition(spec, 0, 0)).toEqual({ lon: 0.5, lat: 1.5 });
    });
});
