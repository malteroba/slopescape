import { describe, expect, it } from 'vitest';
import type { OsmExtractSource } from '@/application/ports/osm-extract-source';
import { OsmTileCache } from '@/application/services/osm-tile-cache';
import { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import { ImportOsmExtractUseCase } from '@/application/usecases/import-osm-extract-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { GeoPolygon } from '@/domain/geo-polygon';
import type { MapLayerDefinition } from '@/domain/map-layer';
import { type OsmElement, type OsmSelector, matchesAnySelector } from '@/domain/osm-element';
import { RegionLimits } from '@/domain/region-limits';
import { tileBounds } from '@/domain/web-mercator';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeElementSpool } from '~/fakes/fake-element-spool';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeOsmElementSource, squareWay } from '~/fakes/fake-osm-element-source';

const IDS_LAYER: MapLayerDefinition<string> = {
    id: 'ids',
    selectors: [{ types: ['way'], key: 'building' }],
    toFeatures: (elements) => elements.map((e) => `${e.type}/${e.id}`),
};
const TREES_LAYER: MapLayerDefinition<string> = {
    id: 'trees',
    selectors: [{ types: ['node'], key: 'natural', value: 'tree' }],
    toFeatures: (elements) => elements.map((e) => `tree/${e.id}`),
};
const LAYERS = { ids: IDS_LAYER, trees: TREES_LAYER };

/** z12 tiles 2160/1436 and 2161/1436 (lon 9.84375–10.01953, lat 47.21957–47.27923). */
const TILE_A = { z: 12, x: 2160, y: 1436 };
const TILE_B = { z: 12, x: 2161, y: 1436 };
const a = tileBounds(TILE_A);
const b = tileBounds(TILE_B);
/** Covers both tiles completely and cuts tiles around them. */
const BOUNDARY = GeoPolygon.create([
    [
        [a.minLon - 0.01, a.minLat - 0.001],
        [b.maxLon + 0.01, a.minLat - 0.001],
        [b.maxLon + 0.01, a.maxLat + 0.001],
        [a.minLon - 0.01, a.maxLat + 0.001],
    ],
]);

const HOUSE = squareWay(1, { building: 'yes' }, [9.9, 47.25]);
/** Crosses the edge between the two tiles. */
const BARN = squareWay(2, { building: 'barn' }, [a.maxLon, 47.25], 0.002);
const TREE: OsmElement = { type: 'node', id: 3, tags: { natural: 'tree' }, position: [9.95, 47.26] };
const OUTSIDE = squareWay(4, { building: 'yes' }, [9.7, 47.25]);

const setup = (): { cache: FakeBlobCache; useCase: ImportOsmExtractUseCase; requested: OsmSelector[][] } => {
    const requested: OsmSelector[][] = [];
    const source: OsmExtractSource = {
        open: async (input) => ({
            name: input,
            boundary: BOUNDARY,
            elements: async function* (selectors) {
                requested.push([...selectors]);
                for (const element of [HOUSE, BARN, TREE, OUTSIDE]) if (matchesAnySelector(element, selectors)) yield element;
            },
        }),
    };
    const cache = new FakeBlobCache();
    return { cache, requested, useCase: new ImportOsmExtractUseCase(LAYERS, source, new FakeElementSpool(), cache, new FakeLogger()) };
};

const cached = async (cache: FakeBlobCache, selectors: readonly OsmSelector[], tile: typeof TILE_A): Promise<number[] | undefined> =>
    (await new OsmTileCache(cache).read(selectors, tile, Infinity))?.map((e) => e.id);

describe('ImportOsmExtractUseCase', () => {
    it('writes every tile inside the boundary for every selector set, empty ones included', async () => {
        const { cache, useCase } = setup();

        const result = await useCase.execute('austria');

        expect(result).toEqual({ extract: 'austria', tiles: 2, selectorSets: 2, elements: 4, written: 4 });
        expect(await cached(cache, IDS_LAYER.selectors, TILE_A)).toEqual([1, 2]);
        expect(await cached(cache, IDS_LAYER.selectors, TILE_B)).toEqual([2]);
        expect(await cached(cache, TREES_LAYER.selectors, TILE_A)).toEqual([]);
        expect(await cached(cache, TREES_LAYER.selectors, TILE_B)).toEqual([3]);
    });

    it('reads the extract once with the selectors of all layers', async () => {
        const { requested, useCase } = setup();

        await useCase.execute('austria');

        expect(requested).toEqual([[...IDS_LAYER.selectors, ...TREES_LAYER.selectors]]);
    });

    it('writes nothing for tiles cut by the boundary', async () => {
        const { cache, useCase } = setup();

        await useCase.execute('austria');

        expect(cache.puts.every((key) => key.endsWith('/12/2160/1436.json') || key.endsWith('/12/2161/1436.json'))).toBe(true);
    });

    it('fills the cache the map layers read, so they need no OSM query', async () => {
        const { cache, useCase } = setup();
        await useCase.execute('austria');
        const overpass = new FakeOsmElementSource([]);

        const result = await new GetMapLayerUseCase(LAYERS, overpass, cache, new RegionLimits(400)).execute(
            'ids',
            BoundingBox.create(9.85, 47.25, 9.95, 47.26)
        );

        expect(result.features).toEqual(['way/1', 'way/2']);
        expect(overpass.calls).toHaveLength(0);
    });
});
