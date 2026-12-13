import { describe, expect, it } from 'vitest';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { ElevationDataUnavailableError, RegionTooLargeError } from '@/domain/errors';
import { RegionLimits } from '@/domain/region-limits';
import { FakeElevationSource } from '~/fakes/fake-elevation-source';

const bbox = BoundingBox.create(9.835, 47.255, 9.935, 47.36);

describe('GetTerrainUseCase', () => {
    it('reads the region with the grid spec computed from the source resolution', async () => {
        const source = new FakeElevationSource();
        const useCase = new GetTerrainUseCase([source], new RegionLimits());

        const result = await useCase.execute(bbox, 32);

        expect(source.requests).toEqual([{ bbox, target: { bbox, width: expect.any(Number), height: 32 } }]);
        expect(result).toMatchObject({ source: 'fake', verticalDatum: 'EGM2008', attribution: 'fake data' });
    });

    it('takes the whole region from the first source that covers it (FR-TERRAIN-008)', async () => {
        const fine = new FakeElevationSource('fine', { metres: 1 }, 5);
        const coarse = new FakeElevationSource('coarse');
        const useCase = new GetTerrainUseCase([fine, coarse], new RegionLimits());

        const result = await useCase.execute(bbox, 64);

        expect(result.source).toBe('fine');
        expect(coarse.requests).toHaveLength(0);
        expect(Math.max(fine.requests[0]!.target.width, fine.requests[0]!.target.height)).toBe(64);
    });

    it('falls back to the next source if the finer one does not cover the region, never mixing them', async () => {
        const fine = new FakeElevationSource('fine', { metres: 1 }, 5);
        fine.covers = false;
        const coarse = new FakeElevationSource('coarse');
        const useCase = new GetTerrainUseCase([fine, coarse], new RegionLimits());

        const result = await useCase.execute(bbox, 64);

        expect(result.source).toBe('coarse');
        expect(result.attribution).toBe('coarse data');
        expect(fine.requests).toHaveLength(1);
    });

    it('fails if no source covers the region', async () => {
        const source = new FakeElevationSource();
        source.covers = false;

        await expect(new GetTerrainUseCase([source], new RegionLimits()).execute(bbox)).rejects.toThrow(ElevationDataUnavailableError);
    });

    it('enforces region limits before reading data', async () => {
        const source = new FakeElevationSource();
        const useCase = new GetTerrainUseCase([source], new RegionLimits(10));

        await expect(useCase.execute(bbox)).rejects.toThrow(RegionTooLargeError);
        expect(source.requests).toHaveLength(0);
    });
});
