import { describe, expect, it } from 'vitest';
import { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { LayerUnavailableError, RegionTooLargeError } from '@/domain/errors';
import type { MapLayerDefinition } from '@/domain/map-layer';
import type { OsmElement } from '@/domain/osm-element';
import { RegionLimits } from '@/domain/region-limits';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeOsmElementSource, squareWay } from '~/fakes/fake-osm-element-source';

/** Inside the single z12 tile 2160/1436 (lon 9.84375–9.93164, lat 47.21957–47.27923). */
const BBOX = BoundingBox.create(9.85, 47.25, 9.86, 47.26);
const DAY_MS = 24 * 60 * 60 * 1000;

const IDS_LAYER: MapLayerDefinition<string> = {
    id: 'ids',
    version: 1,
    selectors: [{ types: ['way'], key: 'building' }],
    toFeatures: (elements) => elements.map((e) => `${e.type}/${e.id}`),
};

const TREES_LAYER: MapLayerDefinition<string> = {
    id: 'trees',
    version: 1,
    selectors: [
        { types: ['node'], key: 'natural', value: 'tree' },
        { types: ['way'], key: 'building' },
    ],
    toFeatures: (elements) => elements.map((e) => `tree:${e.type}/${e.id}`),
};

const TREE: OsmElement = { type: 'node', id: 2, tags: { natural: 'tree' }, position: [9.855, 47.255] };

const setup = (cache = new FakeBlobCache()): { source: FakeOsmElementSource; cache: FakeBlobCache; useCase: GetMapLayerUseCase } => {
    const source = new FakeOsmElementSource([squareWay(1, { building: 'yes' }, [9.855, 47.255]), TREE]);
    const useCase = new GetMapLayerUseCase({ ids: IDS_LAYER, trees: TREES_LAYER }, source, cache, new RegionLimits(400));
    return { source, cache, useCase };
};

describe('GetMapLayerUseCase', () => {
    it('builds the features from the elements of the layer query', async () => {
        const { source, useCase } = setup();

        const result = await useCase.execute('ids', BBOX);

        expect(result).toEqual({ features: ['way/1'], attribution: source.attribution });
    });

    it('queries only the selectors of the requested layer, without duplicates', async () => {
        const { source, useCase } = setup();

        await useCase.execute('trees', BBOX);

        expect(source.calls.map((c) => c.selectors)).toEqual([
            [
                { types: ['node'], key: 'natural', value: 'tree' },
                { types: ['way'], key: 'building' },
            ],
        ]);
    });

    it('queries every layer of a box separately and caches each response', async () => {
        const { source, cache, useCase } = setup();

        await Promise.all([useCase.execute('ids', BBOX), useCase.execute('trees', BBOX)]);

        expect(source.calls.map((c) => c.selectors.length)).toEqual([1, 2]);
        expect(cache.puts.filter((key) => key.startsWith('osm/'))).toHaveLength(2);
    });

    it('caches every layer in its own folder, even with the same selectors', async () => {
        const source = new FakeOsmElementSource([]);
        const useCase = new GetMapLayerUseCase(
            { a: IDS_LAYER, b: { ...IDS_LAYER, id: 'b' } },
            source,
            new FakeBlobCache(),
            new RegionLimits(400)
        );

        await Promise.all([useCase.execute('a', BBOX), useCase.execute('b', BBOX)]);

        expect(source.calls).toHaveLength(2);
    });

    it('serves repeated requests from the cache', async () => {
        const { source, cache, useCase } = setup();

        await useCase.execute('ids', BBOX);
        const result = await useCase.execute('ids', BBOX);

        expect(result.features).toEqual(['way/1']);
        expect(source.calls).toHaveLength(1);
        expect(cache.puts).toEqual([
            expect.stringMatching(/^osm\/ids-[0-9a-f]{8}\/12\/2160\/1436\.json$/),
            'layers/ids-v1/9.850000_47.250000_9.860000_47.260000.json',
        ]);
    });

    it('reuses cached OSM elements after a restart', async () => {
        const { cache, useCase } = setup();
        await useCase.execute('ids', BBOX);
        cache.entries.delete('layers/ids-v1/9.850000_47.250000_9.860000_47.260000.json');

        const { source, useCase: restarted } = setup(cache);
        const result = await restarted.execute('ids', BBOX);

        expect(result.features).toEqual(['way/1']);
        expect(source.calls).toHaveLength(0);
    });

    it('queries again when the layer selectors changed', async () => {
        const { cache, useCase } = setup();
        await useCase.execute('ids', BBOX);

        const source = new FakeOsmElementSource([]);
        const changed = new GetMapLayerUseCase({ ids: { ...TREES_LAYER, id: 'ids' } }, source, cache, new RegionLimits(400));
        cache.entries.delete('layers/ids-v1/9.850000_47.250000_9.860000_47.260000.json');
        await changed.execute('ids', BBOX);

        expect(source.calls).toHaveLength(1);
    });

    it('rebuilds expired features from the cached OSM elements', async () => {
        const { source, cache, useCase } = setup();
        await useCase.execute('ids', BBOX);

        cache.nowMs += 15 * DAY_MS;
        const result = await useCase.execute('ids', BBOX);

        expect(result.features).toEqual(['way/1']);
        expect(source.calls).toHaveLength(1);
    });

    it('rebuilds features cached in another version of the layer from the cached OSM elements', async () => {
        const { cache, useCase } = setup();
        await useCase.execute('ids', BBOX);

        const { source } = setup(cache);
        const toFeatures = (elements: readonly OsmElement[]): string[] => elements.map((e) => `new:${e.id}`);
        const changed = new GetMapLayerUseCase({ ids: { ...IDS_LAYER, version: 2, toFeatures } }, source, cache, new RegionLimits(400));

        expect((await changed.execute('ids', BBOX)).features).toEqual(['new:1']);
        expect((await changed.execute('ids', BBOX)).features).toEqual(['new:1']);
        expect(source.calls).toHaveLength(0);
        expect(cache.puts.filter((key) => key.startsWith('layers/'))).toHaveLength(2);
    });

    it('queries OSM again once the cached elements are a year old', async () => {
        const { source, cache, useCase } = setup();
        await useCase.execute('ids', BBOX);

        cache.nowMs += 364 * DAY_MS;
        await useCase.execute('ids', BBOX);
        expect(source.calls).toHaveLength(1);

        cache.nowMs += 15 * DAY_MS;
        await useCase.execute('ids', BBOX);
        expect(source.calls).toHaveLength(2);
    });

    it('queries every z12 tile covering the region with the tile bounds', async () => {
        const { source, useCase } = setup();

        await useCase.execute('ids', BoundingBox.create(9.9, 47.25, 9.95, 47.26));

        expect(source.calls.map((c) => c.bbox.minLon)).toEqual([9.84375, 9.931640625]);
    });

    it('merges elements of several tiles without duplicates and drops those outside the region', async () => {
        const { source, useCase } = setup();
        const across = squareWay(3, { building: 'yes' }, [9.9316, 47.255], 0.001);
        const outside = squareWay(4, { building: 'yes' }, [9.87, 47.24]);
        source.elements = [across, outside];

        const result = await useCase.execute('ids', BoundingBox.create(9.9, 47.25, 9.95, 47.26));

        expect(source.calls).toHaveLength(2);
        expect(result.features).toEqual(['way/3']);
    });

    it('caches routes cut to each tile and joins their pieces again (FR-FEAT-020)', async () => {
        const { source, cache } = setup();
        const route: OsmElement = {
            type: 'relation',
            id: 5,
            tags: { type: 'route', route: 'bus' },
            members: [
                {
                    type: 'way',
                    ref: 6,
                    role: '',
                    geometry: [
                        [9.9, 47.255],
                        [9.95, 47.255],
                        [10.5, 47.255],
                    ],
                },
            ],
        };
        source.elements = [route];
        const lines = new GetMapLayerUseCase(
            {
                lines: {
                    id: 'lines',
                    version: 1,
                    selectors: [{ types: ['relation'], key: 'route' }],
                    toFeatures: (elements) => elements.flatMap((e) => (e.type === 'relation' ? e.members.map((m) => m.geometry) : [])),
                },
            },
            source,
            cache,
            new RegionLimits(400)
        );

        const result = await lines.execute('lines', BoundingBox.create(9.9, 47.25, 9.95, 47.26));

        expect(result.features).toEqual([
            [
                [9.9, 47.255],
                [9.931640625, 47.255],
            ],
            [
                [9.931640625, 47.255],
                [9.95, 47.255],
                [10.01953125, 47.255],
            ],
        ]);
    });

    it('shares the cached tile queries between overlapping regions', async () => {
        const { source, cache, useCase } = setup();

        await useCase.execute('ids', BBOX);
        await useCase.execute('ids', BoundingBox.create(9.86, 47.24, 9.87, 47.25));

        expect(source.calls).toHaveLength(1);
        expect(cache.puts.filter((key) => key.startsWith('layers/'))).toHaveLength(2);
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

    it('shares one load between concurrent requests for the same layer and box', async () => {
        const { source, cache, useCase } = setup();

        const results = await Promise.all([useCase.execute('ids', BBOX), useCase.execute('ids', BBOX)]);

        expect(results.map((r) => r.features)).toEqual([['way/1'], ['way/1']]);
        expect(source.calls).toHaveLength(1);
        expect(cache.puts).toHaveLength(2);
    });

    it('loads different boxes separately', async () => {
        const { source, useCase } = setup();

        await Promise.all([useCase.execute('ids', BBOX), useCase.execute('ids', BoundingBox.create(9.95, 47.25, 9.96, 47.26))]);

        expect(source.calls).toHaveLength(2);
    });

    it('shares a failure with concurrent requests but retries later requests', async () => {
        const { source, useCase } = setup();
        source.failing = true;

        const results = await Promise.allSettled([useCase.execute('ids', BBOX), useCase.execute('ids', BBOX)]);
        source.failing = false;
        const retry = await useCase.execute('ids', BBOX);

        expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
        expect(retry.features).toEqual(['way/1']);
        expect(source.calls).toHaveLength(2);
    });

    it('asks the source again on a refresh and replaces what is cached (ADR-0058)', async () => {
        const { source, useCase } = setup();
        await useCase.execute('ids', BBOX);
        source.elements = [squareWay(5, { building: 'yes' }, [9.855, 47.255])];

        await useCase.execute('ids', BBOX, { refresh: true });

        expect((await useCase.execute('ids', BBOX)).features).toEqual(['way/5']);
        expect(source.calls).toHaveLength(2);
    });

    it('keeps the cached features when a refresh fails', async () => {
        const { source, useCase } = setup();
        await useCase.execute('ids', BBOX);
        source.failing = true;

        await expect(useCase.execute('ids', BBOX, { refresh: true })).rejects.toThrow(LayerUnavailableError);

        expect((await useCase.execute('ids', BBOX)).features).toEqual(['way/1']);
    });

    it('does not answer a refresh with a normal load that is running', async () => {
        const { source, useCase } = setup();
        await useCase.execute('ids', BBOX);

        await Promise.all([useCase.execute('ids', BBOX), useCase.execute('ids', BBOX, { refresh: true })]);

        expect(source.calls).toHaveLength(2);
    });
});
