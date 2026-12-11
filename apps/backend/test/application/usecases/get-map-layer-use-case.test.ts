import { describe, expect, it } from 'vitest';
import { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError, RegionTooLargeError } from '@/domain/errors';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { RegionLimits } from '@/domain/region-limits';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeOsmElementSource, squareWay } from '~/fakes/fake-osm-element-source';

const BBOX = BoundingBox.create(9.8, 47.2, 9.9, 47.3);

const IDS_LAYER: MapLayerDefinition<string> = {
    id: 'ids',
    selectors: [{ types: ['way'], key: 'building' }],
    toFeatures: (elements) => elements.map((e) => `${e.type}/${e.id}`),
};

const setup = (): { source: FakeOsmElementSource; cache: FakeBlobCache; useCase: GetMapLayerUseCase } => {
    const source = new FakeOsmElementSource([squareWay(1, { building: 'yes' }, [9.85, 47.25])]);
    const cache = new FakeBlobCache();
    const useCase = new GetMapLayerUseCase({ ids: IDS_LAYER }, source, cache, new RegionLimits(400));
    return { source, cache, useCase };
};

describe('GetMapLayerUseCase', () => {
    it('builds the features from the elements selected by the layer', async () => {
        const { source, useCase } = setup();

        const result = await useCase.execute('ids', BBOX);

        expect(result).toEqual({ features: ['way/1'], attribution: source.attribution });
        expect(source.calls[0]?.selectors).toBe(IDS_LAYER.selectors);
    });

    it('serves repeated requests from the cache', async () => {
        const { source, cache, useCase } = setup();

        await useCase.execute('ids', BBOX);
        const result = await useCase.execute('ids', BBOX);

        expect(result.features).toEqual(['way/1']);
        expect(source.calls).toHaveLength(1);
        expect(cache.puts).toEqual(['layers/ids/9.800000_47.200000_9.900000_47.300000.json']);
    });

    it('rejects regions over the limit before fetching', async () => {
        const { source, useCase } = setup();

        await expect(useCase.execute('ids', BoundingBox.create(9, 47, 10, 48))).rejects.toBeInstanceOf(RegionTooLargeError);
        expect(source.calls).toHaveLength(0);
    });

    it('does not cache failures', async () => {
        const { source, cache, useCase } = setup();
        source.failing = true;

        await expect(useCase.execute('ids', BBOX)).rejects.toBeInstanceOf(LayerUnavailableError);
        expect(cache.puts).toEqual([]);
    });

    it('rejects unknown layers', async () => {
        const { useCase } = setup();

        await expect(useCase.execute('nope' as 'ids', BBOX)).rejects.toBeInstanceOf(LayerUnavailableError);
    });
});
