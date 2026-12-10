import { describe, expect, it } from 'vitest';
import { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import type { Region } from '@/domain/region';

describe('GetRegionsUseCase', () => {
    it('lists the regions of the catalog', async () => {
        const region: Region = { id: 'test', name: 'Test', bbox: BoundingBox.create(9, 47, 9.1, 47.1) };

        await expect(new GetRegionsUseCase({ list: async () => [region] }).execute()).resolves.toEqual([region]);
    });
});
