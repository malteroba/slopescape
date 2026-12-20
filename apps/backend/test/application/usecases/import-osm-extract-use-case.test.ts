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
import { FakeSkiAreaCatalog } from '~/fakes/fake-ski-data';
import { skiArea } from '~/fakes/ski-area-fixtures';

const IDS_LAYER: MapLayerDefinition<string> = {
    id: 'ids',
    version: 1,
    selectors: [{ types: ['way'], key: 'building' }],
    toFeatures: (elements) => elements.map((e) => `${e.type}/${e.id}`),
};
const TREES_LAYER: MapLayerDefinition<string> = {
    id: 'trees',
    version: 1,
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

/** A catalog with one ski area per region. */
const catalogOf = (...regions: BoundingBox[]): FakeSkiAreaCatalog => {
    const catalog = new FakeSkiAreaCatalog();
    const areas = regions.map((region, i) => skiArea({ id: `osm-relation-${i}`, name: 'Ski area', region }));
    catalog.stored = { version: 'v1', importedAt: new Date(0), areas };
    return catalog;
};
/** Needs both tiles and the ones west and east of them, which the boundary cuts. */
const BOTH_TILES = BoundingBox.create(a.minLon - 0.005, 47.24, b.maxLon + 0.005, 47.26);

const setup = (
    catalog = catalogOf(BOTH_TILES)
): { cache: FakeBlobCache; useCase: ImportOsmExtractUseCase; requested: OsmSelector[][]; log: FakeLogger } => {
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
    const log = new FakeLogger();
    return { cache, requested, log, useCase: new ImportOsmExtractUseCase(LAYERS, source, catalog, new FakeElementSpool(), cache, log) };
};

const cached = async (cache: FakeBlobCache, layer: MapLayerDefinition<string>, tile: typeof TILE_A): Promise<number[] | undefined> =>
    (await new OsmTileCache(cache).read({ layerId: layer.id, selectors: layer.selectors }, tile, Infinity))?.map((e) => e.id);

describe('ImportOsmExtractUseCase', () => {
    it('writes every ski-area tile inside the boundary for every selector set, empty ones included', async () => {
        const { cache, useCase } = setup();

        const result = await useCase.execute('austria');

        expect(result).toEqual({ extract: 'austria', tiles: 2, selectorSets: 2, elements: 4, written: 4 });
        expect(await cached(cache, IDS_LAYER, TILE_A)).toEqual([1, 2]);
        expect(await cached(cache, IDS_LAYER, TILE_B)).toEqual([2]);
        expect(await cached(cache, TREES_LAYER, TILE_A)).toEqual([]);
        expect(await cached(cache, TREES_LAYER, TILE_B)).toEqual([3]);
    });

    it('writes every layer to a folder named after it and its selectors hash', async () => {
        const { cache, useCase } = setup();

        await useCase.execute('austria');

        const folders = new Set(cache.puts.map((key) => key.split('/')[1]));
        expect([...folders].sort()).toEqual([
            `ids-${OsmTileCache.selectorsHash(IDS_LAYER.selectors)}`,
            `trees-${OsmTileCache.selectorsHash(TREES_LAYER.selectors)}`,
        ]);
    });

    it('writes layers with the same selectors to their own folders', async () => {
        const requested: OsmSelector[][] = [];
        const cache = new FakeBlobCache();
        const source: OsmExtractSource = {
            open: async (input) => ({
                name: input,
                boundary: BOUNDARY,
                elements: async function* (selectors) {
                    requested.push([...selectors]);
                    for (const element of [HOUSE, BARN]) if (matchesAnySelector(element, selectors)) yield element;
                },
            }),
        };
        const copy = { ...IDS_LAYER, id: 'copy' };
        const useCase = new ImportOsmExtractUseCase(
            { ids: IDS_LAYER, copy },
            source,
            catalogOf(BOTH_TILES),
            new FakeElementSpool(),
            cache,
            new FakeLogger()
        );

        const result = await useCase.execute('austria');

        expect(result).toMatchObject({ selectorSets: 1, written: 4 });
        expect(await cached(cache, copy, TILE_A)).toEqual([1, 2]);
        expect(await cached(cache, IDS_LAYER, TILE_A)).toEqual([1, 2]);
    });

    it('reads the extract once with the selectors of all layers', async () => {
        const { requested, useCase } = setup();

        await useCase.execute('austria');

        expect(requested).toEqual([[...IDS_LAYER.selectors, ...TREES_LAYER.selectors]]);
    });

    it('logs the progress of writing per layer', async () => {
        const { log, useCase } = setup();

        await useCase.execute('austria');

        expect(log.messages('info')).toEqual([
            'Importing austria: 2 z12 tiles of ski areas inside the boundary, 2 selector sets',
            'Read 4 elements of austria; writing 4 cache entries',
            'Writing 2 tiles of ids (1/2)',
            'Writing 2 tiles of trees (2/2)',
            'Imported austria: 4 elements, 4 cache entries written',
        ]);
    });

    it('writes a route cut to every tile it runs through (FR-FEAT-020)', async () => {
        const route: OsmElement = {
            type: 'relation',
            id: 5,
            tags: { type: 'route', route: 'bus' },
            members: [
                { type: 'node', ref: 6, role: 'platform', geometry: [[9.9, 47.25]] },
                {
                    type: 'way',
                    ref: 7,
                    role: '',
                    geometry: [
                        [9.9, 47.25],
                        [9.95, 47.25],
                    ],
                },
            ],
        };
        const routes: MapLayerDefinition<string> = {
            id: 'routes',
            version: 1,
            selectors: [{ types: ['relation'], key: 'route' }],
            toFeatures: () => [],
        };
        const cache = new FakeBlobCache();
        const source: OsmExtractSource = {
            open: async (input) => ({
                name: input,
                boundary: BOUNDARY,
                elements: async function* () {
                    yield route;
                },
            }),
        };

        await new ImportOsmExtractUseCase(
            { routes },
            source,
            catalogOf(BOTH_TILES),
            new FakeElementSpool(),
            cache,
            new FakeLogger()
        ).execute('austria');

        const tiles = new OsmTileCache(cache);
        const query = { layerId: routes.id, selectors: routes.selectors };
        expect((await tiles.read(query, TILE_A, Infinity))?.[0]).toMatchObject({
            members: [
                route.type === 'relation' && route.members[0],
                {
                    ref: 7,
                    geometry: [
                        [9.9, 47.25],
                        [a.maxLon, 47.25],
                    ],
                },
            ],
        });
        expect((await tiles.read(query, TILE_B, Infinity))?.[0]).toMatchObject({
            members: [
                {
                    ref: 7,
                    geometry: [
                        [a.maxLon, 47.25],
                        [9.95, 47.25],
                    ],
                },
            ],
        });
    });

    it('writes nothing for tiles cut by the boundary', async () => {
        const { cache, useCase } = setup();

        await useCase.execute('austria');

        expect(cache.puts.every((key) => key.endsWith('/12/2160/1436.json') || key.endsWith('/12/2161/1436.json'))).toBe(true);
    });

    it('writes nothing for tiles without a ski area', async () => {
        const { cache, useCase } = setup(
            catalogOf(BoundingBox.create(9.85, 47.24, 9.87, 47.26), BoundingBox.create(9.86, 47.23, 9.9, 47.25))
        );

        expect(await useCase.execute('austria')).toMatchObject({ tiles: 1, written: 2 });

        expect(await cached(cache, IDS_LAYER, TILE_A)).toEqual([1, 2]);
        expect(await cached(cache, IDS_LAYER, TILE_B)).toBeUndefined();
    });

    it('does not read an extract without ski areas', async () => {
        const { cache, requested, useCase } = setup(catalogOf(BoundingBox.create(134.52, 35.38, 134.57, 35.42)));

        expect(await useCase.execute('austria')).toMatchObject({ tiles: 0, elements: 0, written: 0 });

        expect(requested).toEqual([]);
        expect(cache.puts).toEqual([]);
    });

    it('fails without a ski-area catalog', async () => {
        const { useCase } = setup(new FakeSkiAreaCatalog());

        await expect(useCase.execute('austria')).rejects.toThrow('No ski-area catalog');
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
