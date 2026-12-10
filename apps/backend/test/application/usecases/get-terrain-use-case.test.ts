import { describe, expect, it } from 'vitest';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { RegionTooLargeError } from '@/domain/errors';
import { samplePosition } from '@/domain/grid-spec';
import { RegionLimits } from '@/domain/region-limits';
import { FakeElevationTileSource, fakeElevationAt } from '~/fakes/fake-elevation-tile-source';

const SLOPE_PER_PIXEL = 1000 * FakeElevationTileSource.PIXEL_DEG;

describe('GetTerrainUseCase', () => {
    it('reads a single-tile region with the computed grid spec', async () => {
        const source = new FakeElevationTileSource();
        const useCase = new GetTerrainUseCase(source, new RegionLimits());

        const result = await useCase.execute(BoundingBox.create(9.835, 47.255, 9.935, 47.36), 32);

        expect(source.requests).toEqual([{ tile: new DemTileId(47, 9), bbox: BoundingBox.create(9.835, 47.255, 9.935, 47.36) }]);
        expect(result.grid.spec.height).toBe(32);
        expect(result.source).toBe('fake');
        expect(result.attribution).toBe('fake data');
    });

    it('mosaics regions spanning several tiles seamlessly', async () => {
        const source = new FakeElevationTileSource();
        const useCase = new GetTerrainUseCase(source, new RegionLimits());
        const bbox = BoundingBox.create(9.95, 47.95, 10.05, 48.05);

        const { grid } = await useCase.execute(bbox, 40);

        expect(source.requests.map((r) => r.tile)).toEqual([
            new DemTileId(47, 9),
            new DemTileId(47, 10),
            new DemTileId(48, 9),
            new DemTileId(48, 10),
        ]);
        for (let col = 0; col < grid.spec.width; col++) {
            const expected = fakeElevationAt(samplePosition(grid.spec, col, 0).lon);
            expect(Math.abs(grid.values[col]! - expected)).toBeLessThanOrEqual(SLOPE_PER_PIXEL / 2);
        }
    });

    it('fills tiles without data with zero', async () => {
        const source = new FakeElevationTileSource();
        source.missingTiles.push(new DemTileId(47, 10));
        const useCase = new GetTerrainUseCase(source, new RegionLimits());

        const { grid } = await useCase.execute(BoundingBox.create(9.95, 47.5, 10.05, 47.6), 20);

        expect(grid.values[0]).toBeGreaterThan(1900);
        expect(grid.values[grid.spec.width - 1]).toBe(0);
        expect(grid.noDataFill).toBe('zero');
    });

    it('enforces region limits before reading data', async () => {
        const source = new FakeElevationTileSource();
        const useCase = new GetTerrainUseCase(source, new RegionLimits(10));

        await expect(useCase.execute(BoundingBox.create(9.835, 47.255, 9.935, 47.36))).rejects.toThrow(RegionTooLargeError);
        expect(source.requests).toHaveLength(0);
    });
});
