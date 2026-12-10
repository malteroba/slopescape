import { describe, expect, it } from 'vitest';
import { TerrainService } from '@/application/services/terrain-service';
import { BoundingBox } from '@/domain/bounding-box';
import { DemTileId } from '@/domain/dem-tile-id';
import { ElevationDataUnavailableError, RegionTooLargeError } from '@/domain/errors';
import { RegionLimits } from '@/domain/region-limits';
import { FakeElevationTileSource } from '~/fakes/fake-elevation-tile-source';

describe('TerrainService', () => {
    it('reads the covering tile with the computed grid spec', async () => {
        const source = new FakeElevationTileSource();
        const service = new TerrainService(source, new RegionLimits());

        const result = await service.getTerrain(BoundingBox.create(9.835, 47.255, 9.935, 47.36), 32);

        expect(source.requests).toHaveLength(1);
        expect(source.requests[0]?.tile).toEqual(new DemTileId(47, 9));
        expect(result.grid.spec.height).toBe(32);
        expect(result.source).toBe('fake');
    });

    it('enforces region limits before reading data', async () => {
        const source = new FakeElevationTileSource();
        const service = new TerrainService(source, new RegionLimits(10));

        await expect(service.getTerrain(BoundingBox.create(9.835, 47.255, 9.935, 47.36))).rejects.toThrow(RegionTooLargeError);
        expect(source.requests).toHaveLength(0);
    });

    it('rejects regions spanning multiple tiles until mosaicking exists', async () => {
        const service = new TerrainService(new FakeElevationTileSource(), new RegionLimits());

        await expect(service.getTerrain(BoundingBox.create(9.95, 47.2, 10.05, 47.3))).rejects.toThrow(ElevationDataUnavailableError);
    });
});
