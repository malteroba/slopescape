import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    type BaseMapDelivery,
    PROBLEM_CONTENT_TYPE,
    type SnowSeasonResponseDto,
    TERRAIN_CONTENT_TYPE,
    TEXTURE_ATTRIBUTIONS_HEADER,
    TEXTURE_SOURCES_HEADER,
    decodeAttributionsHeader,
    decodeTerrain,
} from '@slopescape/contracts';
import { buildServer } from '@/adapters/in/http/server';
import { DAMUELS_MELLAU, StaticRegionCatalog } from '@/adapters/out/static/static-region-catalog';
import type { OsmQueryStatus } from '@/application/ports/osm-query-monitor';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { SnowRatings } from '@/application/services/snow-ratings';
import { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';
import { GetBaseMapTileUseCase } from '@/application/usecases/get-base-map-tile-use-case';
import { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import { GetSkiAreaFeaturesUseCase } from '@/application/usecases/get-ski-area-features-use-case';
import { GetSkiAreaUseCase } from '@/application/usecases/get-ski-area-use-case';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { GetSnowSeasonUseCase } from '@/application/usecases/get-snow-season-use-case';
import { GetStatusUseCase } from '@/application/usecases/get-status-use-case';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { GetTextureUseCase } from '@/application/usecases/get-texture-use-case';
import { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import { ListSnowDepthsUseCase } from '@/application/usecases/list-snow-depths-use-case';
import { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import { AVALANCHE_BARRIERS_LAYER } from '@/domain/avalanche-barriers';
import { BUILDINGS_LAYER } from '@/domain/buildings';
import { BUS_ROUTES_LAYER } from '@/domain/bus-routes';
import { CLIFFS_LAYER } from '@/domain/cliffs';
import { DAMS_LAYER } from '@/domain/dams';
import { LAND_COVER_LAYER } from '@/domain/land-cover';
import { PATHS_LAYER } from '@/domain/paths';
import { PEAKS_LAYER } from '@/domain/peaks';
import { PLACES_LAYER } from '@/domain/places';
import { POIS_LAYER } from '@/domain/pois';
import { RegionLimits } from '@/domain/region-limits';
import { ROADS_LAYER } from '@/domain/roads';
import type { SnowMeasurement } from '@/domain/snow-depth';
import { TREES_LAYER } from '@/domain/trees';
import { FakeBlobCache } from '~/fakes/fake-blob-cache';
import { FakeElevationSource } from '~/fakes/fake-elevation-source';
import { FakeImageEncoder } from '~/fakes/fake-image-encoder';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeMapTileSource } from '~/fakes/fake-map-tile-source';
import { FakeOsmElementSource, squareWay } from '~/fakes/fake-osm-element-source';
import { FakeSkiFeatureStore } from '~/fakes/fake-ski-data';
import { FakeSnowHistory, depthsOfWinters, snowStation } from '~/fakes/fake-snow-history';
import { FakeForecastSource, FakeSnowDepthSource, FakeSnowDepthStore, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

const readyIndex = (): SkiAreaIndex => {
    const index = new SkiAreaIndex();
    index.replace({
        version: 'v1',
        importedAt: new Date(0),
        areas: [
            skiArea({ id: 'osm-relation-1', name: 'Damüls Mellau' }),
            skiArea({
                id: 'osm-relation-2',
                name: 'Lech Zürs',
                otherPlaces: [{ countryCode: 'CH', countryName: 'Switzerland', regionName: 'Grisons' }],
                runConvention: 'europe',
                statistics: { runLengthKm: { easy: 87.50012345 }, minElevationM: 1304.4, maxElevationM: 2810.5 },
                runElevationM: 1800,
                website: 'https://www.lechzuers.com/',
            }),
            skiArea({ id: 'osm-relation-3', name: 'Big Area' }),
        ],
    });
    return index;
};

const featureStore = new FakeSkiFeatureStore();
featureStore.stored.set('osm-relation-1', {
    lifts: [
        {
            name: 'Uga',
            liftType: 'chair_lift',
            tunnel: true,
            details: { capacity: 2400, occupancy: 6, durationS: 270, heating: false },
            lines: [Int32Array.of(9_870_000, 47_270_000, 9_890_000, 47_290_000)],
        },
    ],
    runs: [
        {
            uses: ['downhill'],
            difficulty: 'easy',
            tunnel: true,
            details: { grooming: 'classic', lit: true },
            isArea: false,
            lines: [Int32Array.of(1_000_000, 2_000_000, 3_000_000, 4_000_000), Int32Array.of(5_000_000, 6_000_000, 7_000_000, 8_000_000)],
        },
    ],
});

featureStore.stored.set('osm-relation-3', {
    lifts: [],
    runs: Array.from({ length: 50 }, (_, i) => ({ uses: ['downhill'], isArea: false, lines: [Int32Array.of(i, i, i + 1, i + 1)] })),
});

const OSM_STATUS: OsmQueryStatus = {
    queued: 2,
    running: { startedAt: Date.UTC(2026, 11, 12, 10), endpoint: undefined },
    pausedEndpoints: [{ endpoint: 'overpass-api.de', until: Date.UTC(2026, 11, 12, 10, 0, 30), reason: 'answered 429' }],
    completed: 5,
    failed: 1,
};

const osm = new FakeOsmElementSource([
    squareWay(7, { 'building': 'hut', 'name': 'Uga Alp', 'building:levels': '2' }, [9.88, 47.28]),
    squareWay(8, { natural: 'wood' }, [9.875, 47.275]),
    { type: 'node', id: 9, tags: { natural: 'tree', leaf_type: 'broadleaved' }, position: [9.881, 47.281] },
    { type: 'node', id: 13, tags: { natural: 'peak', name: 'Hoher Fraßen', ele: '1979' }, position: [9.882, 47.282] },
    { type: 'node', id: 14, tags: { place: 'village', name: 'Damüls' }, position: [9.883, 47.283] },
    { type: 'node', id: 15, tags: { amenity: 'restaurant', name: 'Uga Alp', cuisine: 'regional' }, position: [9.884, 47.283] },
    {
        type: 'way',
        id: 16,
        tags: { highway: 'track' },
        geometry: [
            [9.885, 47.285],
            [9.886, 47.285],
        ],
    },
    {
        type: 'way',
        id: 10,
        tags: { barrier: 'fence', fence: 'avalanche' },
        geometry: [
            [9.882, 47.282],
            [9.883, 47.282],
        ],
    },
    {
        type: 'way',
        id: 12,
        tags: { highway: 'secondary' },
        geometry: [
            [9.884, 47.284],
            [9.885, 47.284],
        ],
    },
    {
        type: 'way',
        id: 11,
        tags: { natural: 'cliff' },
        geometry: [
            [9.884, 47.284],
            [9.885, 47.284],
        ],
    },
    {
        type: 'way',
        id: 12,
        tags: { waterway: 'dam' },
        geometry: [
            [9.886, 47.284],
            [9.887, 47.284],
            [9.887, 47.2841],
            [9.886, 47.284],
        ],
    },
]);

const SNOW_STATION = snowStation({ id: 1, station: 'Uga', elevationM: 1800.4 });
const SNOW_HISTORY = new FakeSnowHistory([
    { station: SNOW_STATION, depths: depthsOfWinters([2016, 2017, 2018, 2019, 2020, 2021, 2026], (year) => (year === 2026 ? 33 : 50)) },
]);
const RATINGS = new SnowRatings();
RATINGS.replace({
    reliabilities: new Map([['osm-relation-2', { elevationM: 1800, snowDays: 0.756, snowDaysByMonth: [0.5, 0.8, 0.9, 0.824] }]]),
    stations: [{ ...SNOW_STATION, snowDaysByMonth: [1, 1, 1, 1] }],
});

const NO_RATINGS = new SnowRatings();
NO_RATINGS.replace({ reliabilities: new Map(), stations: [] });

const createApp = (
    index: SkiAreaIndex = readyIndex(),
    staticDir?: string,
    osmSource = osm,
    delivery: BaseMapDelivery = 'backend',
    snowDepths: readonly SnowMeasurement[] | null = [measurement({ depthCm: 84.6, elevationM: 1800.4 })],
    snowRatings: SnowRatings = NO_RATINGS
): Promise<FastifyInstance> => {
    const elevation = new FakeElevationSource();
    const snowDepthStore = new FakeSnowDepthStore();
    if (snowDepths) snowDepthStore.save('fake', snowDepths, NOW);
    const getSnowDepth = new GetSnowDepthUseCase(index, [new FakeSnowDepthSource('fake', [])], snowDepthStore, () => NOW.getTime());
    return buildServer(
        {
            getTerrain: new GetTerrainUseCase([elevation], new RegionLimits()),
            getRegions: new GetRegionsUseCase(new StaticRegionCatalog([DAMUELS_MELLAU])),
            getAttributions: new GetAttributionsUseCase([elevation]),
            getTexture: new GetTextureUseCase(
                {
                    aerial: { base: [new FakeMapTileSource('ortho', [0, 128, 0, 255])], overlays: [] },
                    topo: { base: [new FakeMapTileSource('topo', [255, 255, 255, 255])], overlays: [] },
                },
                new FakeImageEncoder(),
                new FakeBlobCache(),
                new RegionLimits(),
                { maxTextureSize: 512 }
            ),
            searchSkiAreas: new SearchSkiAreasUseCase(index),
            listSkiAreas: new ListSkiAreasUseCase(index),
            listSnowDepths: new ListSnowDepthsUseCase(
                index,
                new ListSkiAreasUseCase(index),
                [new FakeSnowDepthSource('fake', [])],
                snowDepthStore,
                new FakeLogger(),
                () => NOW.getTime()
            ),
            snowRatings,
            getSkiArea: new GetSkiAreaUseCase(index),
            getSkiAreaFeatures: new GetSkiAreaFeaturesUseCase({ index, store: featureStore }, 'Fake ski data', { hideCutNeighbours: true }),
            getMapLayer: new GetMapLayerUseCase(
                {
                    'buildings': BUILDINGS_LAYER,
                    'landcover': LAND_COVER_LAYER,
                    'trees': TREES_LAYER,
                    'avalanche-barriers': AVALANCHE_BARRIERS_LAYER,
                    'cliffs': CLIFFS_LAYER,
                    'dams': DAMS_LAYER,
                    'roads': ROADS_LAYER,
                    'peaks': PEAKS_LAYER,
                    'places': PLACES_LAYER,
                    'pois': POIS_LAYER,
                    'paths': PATHS_LAYER,
                    'bus-routes': BUS_ROUTES_LAYER,
                },
                osmSource,
                new FakeBlobCache(),
                new RegionLimits()
            ),
            baseMap: {
                providerUrl: 'https://tiles.example/{z}/{y}/{x}.jpg',
                delivery,
                getTile: new GetBaseMapTileUseCase({
                    urlTemplate: 'https://tiles.example/{z}/{y}/{x}.jpg',
                    attribution: '© base map',
                    maxZoom: 11,
                    readEncodedTile: async ({ z }) =>
                        z === 0 ? undefined : { bytes: Uint8Array.of(0xff, 0xd8), contentType: 'image/jpeg' },
                }),
            },
            weather: {
                getForecast: new GetWeatherForecastUseCase(index, new FakeForecastSource(), new FakeLogger(), () => NOW.getTime()),
                getSnowSeason: new GetSnowSeasonUseCase(index, snowRatings, SNOW_HISTORY, getSnowDepth, () => NOW.getTime()),
                getSnowDepth,
            },
            getStatus: new GetStatusUseCase({ status: () => OSM_STATUS }),
        },
        { staticDir }
    );
};

describe('weather of a ski area (FR-WEATHER-001/002)', () => {
    it('returns the forecast', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-2/forecast' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('public, max-age=300');
        expect(response.json()).toEqual({
            elevationsM: [2811, 1304],
            days: [{ date: '2026-12-24', snowfallCm: [12.3, 6.2], rainMm: [0, 1.3], cloudCoverPercent: 80, freezingLevelM: 1500 }],
            updatedAt: '2026-12-24T12:00:00.000Z',
            provider: { name: 'Fake', url: 'https://weather.example/' },
        });
    });

    it('returns the snow depth', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-1/snow-depth' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({
            measurements: [
                {
                    station: 'Uga',
                    elevationM: 1800,
                    distanceKm: 0.8,
                    depthCm: 85,
                    measuredAt: '2026-12-24T11:00:00.000Z',
                    provider: { name: 'Fake', url: 'https://snow.example/' },
                },
            ],
        });
    });

    it('answers 404 for unknown ski areas and 502 without snow depths of a network', async () => {
        const app = await createApp(undefined, undefined, undefined, undefined, null);
        for (const path of ['forecast', 'snow-depth']) {
            const unknown = await app.inject({ url: `/api/v1/ski-areas/nope/${path}` });
            expect(unknown.statusCode).toBe(404);
        }
        const failed = await app.inject({ url: '/api/v1/ski-areas/osm-relation-1/snow-depth' });
        expect(failed.statusCode).toBe(502);
        expect(failed.json()).toMatchObject({ type: 'https://slopescape.local/problems/weather-unavailable' });
    });
});

describe('GET /api/v1/terrain', () => {
    it('returns the binary terrain format', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/terrain?bbox=9.835,47.255,9.935,47.36&maxSize=16' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe(TERRAIN_CONTENT_TYPE);
        const { header, values } = decodeTerrain(new Uint8Array(response.rawPayload).buffer);
        expect(header.height).toBe(16);
        expect(values).toHaveLength(header.width * header.height);
        expect(header.minElevation).toBeGreaterThan(1800);
        expect([header.source, header.verticalDatum, header.attribution]).toEqual(['fake', 'EGM2008', 'fake data']);
    });

    it.each(['br', 'gzip'])('compresses the terrain with %s when the client accepts it', async (encoding) => {
        const response = await (
            await createApp()
        ).inject({
            url: '/api/v1/terrain?bbox=9.835,47.255,9.935,47.36&maxSize=64',
            headers: { 'accept-encoding': encoding },
        });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-encoding']).toBe(encoding);
    });

    it.each([
        ['missing bbox', '/api/v1/terrain', 400, 'invalid-bbox'],
        ['malformed bbox', '/api/v1/terrain?bbox=1,2,3', 400, 'invalid-bbox'],
        ['inverted bbox', '/api/v1/terrain?bbox=10,47,9,48', 400, 'invalid-bbox'],
        ['maxSize out of range', '/api/v1/terrain?bbox=9.835,47.255,9.935,47.36&maxSize=5000', 400, 'invalid-bbox'],
        ['region too large', '/api/v1/terrain?bbox=9.1,47.1,9.9,47.9', 422, 'region-too-large'],
    ])('maps %s to problem+json', async (_name, url, status, suffix) => {
        const response = await (await createApp()).inject({ url });

        expect(response.statusCode).toBe(status);
        expect(response.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
        expect(response.json()).toMatchObject({ status, type: expect.stringMatching(new RegExp(`/${suffix}$`)) });
    });
});

describe('GET /api/v1/health', () => {
    it('reports ok', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/health' });

        expect(response.json()).toEqual({ status: 'ok' });
    });
});

describe('GET /api/v1/regions', () => {
    it('lists the predefined regions', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/regions' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual([
            { id: 'damuels-mellau', name: 'Damüls-Mellau', bbox: { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 } },
        ]);
    });
});

describe('GET /api/v1/attributions', () => {
    it('lists the attributions of all sources', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/attributions' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual(['fake data']);
    });
});

describe('GET /api/v1/status', () => {
    it('reports the OSM query queue with ISO times', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/status' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.json()).toEqual({
            osm: {
                queued: 2,
                running: { startedAt: '2026-12-12T10:00:00.000Z', endpoint: null },
                pausedEndpoints: [{ endpoint: 'overpass-api.de', until: '2026-12-12T10:00:30.000Z', reason: 'answered 429' }],
                completed: 5,
                failed: 1,
            },
        });
    });
});

describe('GET /api/v1/texture', () => {
    it('returns the image with sources and attributions', async () => {
        const response = await (
            await createApp()
        ).inject({ url: '/api/v1/texture?bbox=9.835,47.255,9.935,47.36&style=aerial&maxSize=256' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe('image/x-rgba');
        expect(response.headers['cache-control']).toBe('public, max-age=86400');
        expect(response.headers[TEXTURE_SOURCES_HEADER]).toBe('ortho');
        expect(decodeAttributionsHeader(String(response.headers[TEXTURE_ATTRIBUTIONS_HEADER]))).toEqual({ onMap: ['© ortho'], about: [] });
        expect(response.rawPayload.byteLength).toBeGreaterThan(0);
    });

    it('defaults to the aerial style', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/texture?bbox=9.835,47.255,9.935,47.36&maxSize=256' });

        expect(response.headers[TEXTURE_SOURCES_HEADER]).toBe('ortho');
    });

    it('serves map styles like topo', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/texture?bbox=9.835,47.255,9.935,47.36&style=topo&maxSize=256' });

        expect(response.statusCode).toBe(200);
        expect(response.headers[TEXTURE_SOURCES_HEADER]).toBe('topo');
    });

    it.each([
        ['unknown style', '/api/v1/texture?bbox=9.835,47.255,9.935,47.36&style=satellite', 400, 'invalid-bbox'],
        ['maxSize out of range', '/api/v1/texture?bbox=9.835,47.255,9.935,47.36&maxSize=10', 400, 'invalid-bbox'],
        ['region too large', '/api/v1/texture?bbox=9.1,47.1,9.9,47.9', 422, 'region-too-large'],
    ])('maps %s to problem+json', async (_name, url, status, suffix) => {
        const response = await (await createApp()).inject({ url });

        expect(response.statusCode).toBe(status);
        expect(response.json()).toMatchObject({ status, type: expect.stringMatching(new RegExp(`/${suffix}$`)) });
    });
});

describe('GET /api/v1/ski-areas', () => {
    it('returns ranked suggestions', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas?q=damul' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('public, max-age=3600');
        const body = response.json<{ items: { id: string; name: string }[]; catalogVersion: string }>();
        expect(body.catalogVersion).toBe('v1');
        expect(body.items.map((item) => item.id)).toEqual(['osm-relation-1']);
    });

    it.each([
        ['missing q', '/api/v1/ski-areas'],
        ['too short q', '/api/v1/ski-areas?q=d'],
        ['limit out of range', '/api/v1/ski-areas?q=damuels&limit=500'],
    ])('rejects %s with 400', async (_name, url) => {
        const response = await (await createApp()).inject({ url });

        expect(response.statusCode).toBe(400);
        expect(response.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
    });

    it('answers 503 before the first import', async () => {
        const response = await (await createApp(new SkiAreaIndex())).inject({ url: '/api/v1/ski-areas?q=damuels' });

        expect(response.statusCode).toBe(503);
        expect(response.json<{ type: string }>().type).toContain('catalog-not-ready');
    });
});

describe('snow reliability (FR-SNOW-001, FR-SNOW-004)', () => {
    const createRatedApp = (ratings: SnowRatings): Promise<FastifyInstance> =>
        createApp(undefined, undefined, undefined, undefined, undefined, ratings);
    const RELIABILITY = { snowDaysPercent: 76, monthsPercent: [50, 80, 90, 82], elevationM: 1800 };

    it.each(['/api/v1/ski-areas/osm-relation-2', '/api/v1/ski-areas?q=lech', '/api/v1/ski-areas/list'])('is part of %s', async (url) => {
        const response = await (await createRatedApp(RATINGS)).inject({ url });
        const body = response.json<{ id: string; snowReliability?: unknown; items?: { id: string; snowReliability?: unknown }[] }>();
        expect((body.items ?? [body]).find(({ id }) => id === 'osm-relation-2')?.snowReliability).toEqual(RELIABILITY);
    });

    it('is asked for again while it is still being calculated', async () => {
        const app = await createRatedApp(new SnowRatings());
        const response = await app.inject({ url: '/api/v1/ski-areas/list' });
        expect(response.headers['cache-control']).toBe('no-cache');
        expect(response.body).not.toContain('snowReliability');
    });

    it('comes with the season of a station', async () => {
        const response = await (await createRatedApp(RATINGS)).inject({ url: '/api/v1/ski-areas/osm-relation-2/snow-season' });
        expect(response.statusCode).toBe(200);
        const { season } = response.json<SnowSeasonResponseDto>();
        expect(season).toMatchObject({
            startsOn: '2026-11-01',
            usual: { firstWinter: '2016/17', lastWinter: '2025/26' },
            station: 'Uga',
            elevationM: 1800,
            provider: { name: 'Fake', url: 'https://snow.example/' },
        });
        expect(season!.usual!.medianCm).toHaveLength(181);
        expect(season!.currentCm.at(-1)).toBe(33);
    });

    it('has no season without a suitable station', async () => {
        const response = await (await createRatedApp(RATINGS)).inject({ url: '/api/v1/ski-areas/osm-relation-1/snow-season' });
        expect(response.json()).toEqual({});
    });

    it('answers 503 instead of no season until the stations are known, which is not to be cached', async () => {
        const response = await (await createRatedApp(new SnowRatings())).inject({ url: '/api/v1/ski-areas/osm-relation-2/snow-season' });
        expect(response.statusCode).toBe(503);
        expect(response.json()).toMatchObject({ type: expect.stringContaining('snow-ratings-not-ready') as string });
        expect(response.headers['cache-control']).toBeUndefined();
    });
});

describe('GET /api/v1/ski-areas/list', () => {
    it('returns what the list shows of every downhill ski area with runs (FR-SEARCH-015)', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/list' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('public, max-age=3600');
        const body = response.json<{ items: { id: string }[]; catalogVersion: string }>();
        expect(body.catalogVersion).toBe('v1');
        expect(body.items).toHaveLength(1);
        expect(body.items[0]).toEqual({
            id: 'osm-relation-2',
            name: 'Lech Zürs',
            countryCode: 'AT',
            country: 'Austria',
            otherPlaces: [{ countryCode: 'CH', country: 'Switzerland', region: 'Grisons' }],
            runConvention: 'europe',
            liftCount: 10,
            location: [9.85, 47.25],
            statistics: { runLengthKm: { easy: 87.5 }, minElevationM: 1304, maxElevationM: 2811 },
            website: 'https://www.lechzuers.com/',
            snowDepth: {
                mountain: {
                    station: 'Uga',
                    elevationM: 1800,
                    distanceKm: 0.8,
                    depthCm: 85,
                    measuredAt: '2026-12-24T11:00:00.000Z',
                    provider: { name: 'Fake', url: 'https://snow.example/' },
                },
            },
        });
    });

    it('leaves out the snow depth where no station is near', async () => {
        const app = await createApp(undefined, undefined, undefined, undefined, []);
        const { items } = (await app.inject({ url: '/api/v1/ski-areas/list' })).json<{ items: object[] }>();
        expect(items[0]).not.toHaveProperty('snowDepth');
    });

    it('answers 503 before the first import', async () => {
        const response = await (await createApp(new SkiAreaIndex())).inject({ url: '/api/v1/ski-areas/list' });

        expect(response.statusCode).toBe(503);
    });
});

describe('GET /api/v1/base-map', () => {
    it('names the configured address of the images', async () => {
        const tileUrl = async (delivery: BaseMapDelivery): Promise<string> => {
            const app = await createApp(undefined, undefined, undefined, delivery);
            return (await app.inject({ url: '/api/v1/base-map' })).json<{ tileUrl: string }>().tileUrl;
        };
        expect(await tileUrl('backend')).toBe('/api/v1/base-map/{z}/{x}/{y}.jpg');
        expect(await tileUrl('direct')).toBe('https://tiles.example/{z}/{y}/{x}.jpg');
    });
});

describe('GET /api/v1/base-map/{z}/{x}/{y}.jpg', () => {
    it('returns the image as the provider delivers it (FR-SEARCH-017)', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/base-map/6/34/22.jpg' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toBe('image/jpeg');
        expect(response.headers['cache-control']).toBe('public, max-age=604800');
        expect([...response.rawPayload]).toEqual([0xff, 0xd8]);
    });

    it.each(['0/0/0', '12/0/0', '1/2/0'])('answers 404 for %s, which the map does not have', async (tile) => {
        const response = await (await createApp()).inject({ url: `/api/v1/base-map/${tile}.jpg` });

        expect(response.statusCode).toBe(404);
        expect(response.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
    });

    it.each(['a/0/0', '1/-1/0', '1/0.5/0'])('answers 400 for %s', async (tile) => {
        expect((await (await createApp()).inject({ url: `/api/v1/base-map/${tile}.jpg` })).statusCode).toBe(400);
    });
});

describe('GET /api/v1/ski-areas/{id}', () => {
    it('returns the ski area', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-2' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('public, max-age=3600');
        expect(response.json<{ id: string; name: string }>()).toMatchObject({
            id: 'osm-relation-2',
            name: 'Lech Zürs',
            runConvention: 'europe',
            statistics: { runLengthKm: { easy: 87.5 }, minElevationM: 1304, maxElevationM: 2811 },
            liftCount: 10,
            website: 'https://www.lechzuers.com/',
        });
    });

    it('answers 404 for unknown IDs', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-999' });

        expect(response.statusCode).toBe(404);
        expect(response.json<{ type: string }>().type).toContain('ski-area-not-found');
    });

    it('answers 503 before the first import', async () => {
        const response = await (await createApp(new SkiAreaIndex())).inject({ url: '/api/v1/ski-areas/osm-relation-1' });

        expect(response.statusCode).toBe(503);
    });
});

describe('GET /api/v1/ski-areas/{id}/features', () => {
    it('returns lifts and runs as GeoJSON', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-1/features' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toBe('public, max-age=3600');
        expect(response.json()).toEqual({
            type: 'FeatureCollection',
            attribution: 'Fake ski data',
            features: [
                {
                    type: 'Feature',
                    properties: {
                        kind: 'lift',
                        name: 'Uga',
                        liftType: 'chair_lift',
                        tunnel: true,
                        capacity: 2400,
                        occupancy: 6,
                        durationS: 270,
                        heating: false,
                    },
                    geometry: {
                        type: 'LineString',
                        coordinates: [
                            [9.87, 47.27],
                            [9.89, 47.29],
                        ],
                    },
                },
                {
                    type: 'Feature',
                    properties: {
                        kind: 'run',
                        uses: ['downhill'],
                        difficulty: 'easy',
                        tunnel: true,
                        grooming: 'classic',
                        lit: true,
                        isArea: false,
                    },
                    geometry: {
                        type: 'MultiLineString',
                        coordinates: [
                            [
                                [1, 2],
                                [3, 4],
                            ],
                            [
                                [5, 6],
                                [7, 8],
                            ],
                        ],
                    },
                },
            ],
        });
    });

    it('compresses the response when the client accepts gzip', async () => {
        const response = await (
            await createApp()
        ).inject({
            url: '/api/v1/ski-areas/osm-relation-3/features',
            headers: { 'accept-encoding': 'gzip' },
        });

        expect(response.headers['content-encoding']).toBe('gzip');
    });

    it('returns an empty collection for areas without stored features', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-2/features' });

        expect(response.json<{ features: unknown[] }>().features).toEqual([]);
    });

    it('answers 404 for unknown IDs and 503 before the first import', async () => {
        expect((await (await createApp()).inject({ url: '/api/v1/ski-areas/osm-relation-999/features' })).statusCode).toBe(404);
        expect((await (await createApp(new SkiAreaIndex())).inject({ url: '/api/v1/ski-areas/osm-relation-1/features' })).statusCode).toBe(
            503
        );
    });
});

describe('static frontend', () => {
    const createFrontendDir = async (): Promise<string> => {
        const dir = await mkdtemp(path.join(tmpdir(), 'slopescape-static-'));
        await mkdir(path.join(dir, 'assets'));
        await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>SlopeScape</title>');
        await writeFile(path.join(dir, 'assets', 'index-abc123.js'), 'console.log(1);');
        return dir;
    };

    it('serves index.html for / and revalidates it', async () => {
        const app = await createApp(readyIndex(), await createFrontendDir());

        const response = await app.inject({ url: '/?skiArea=osm-relation-2' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toContain('text/html');
        expect(response.headers['cache-control']).toBe('no-cache');
    });

    it('caches hashed assets forever', async () => {
        const app = await createApp(readyIndex(), await createFrontendDir());

        const response = await app.inject({ url: '/assets/index-abc123.js' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toContain('immutable');
    });

    it('keeps API problems for unknown API paths', async () => {
        const app = await createApp(readyIndex(), await createFrontendDir());

        const response = await app.inject({ url: '/api/v1/unknown' });

        expect(response.statusCode).toBe(404);
    });

    it('does not serve files without a static directory', async () => {
        const response = await (await createApp()).inject({ url: '/' });

        expect(response.statusCode).toBe(404);
    });
});

describe('GET /api/v1/layers/:layer', () => {
    it('returns the buildings in the box', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/buildings?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        expect(response.headers['cache-control']).toContain('max-age');
        const body = response.json();
        expect(body).toMatchObject({
            layer: 'buildings',
            attribution: '© OpenStreetMap contributors (ODbL)',
            features: [{ id: 'way/7', category: 'hut', name: 'Uga Alp', levels: 2, shape: { type: 'footprint' } }],
        });
        expect(body.features[0].shape.ring).toHaveLength(4);
    });

    it('returns the land cover in the box', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/landcover?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        const body = response.json();
        expect(body).toMatchObject({ layer: 'landcover', features: [{ id: 'way/8', type: 'area', kind: 'forest' }] });
        expect(body.features[0].rings[0]).toHaveLength(4);
    });

    it('returns the single trees in the box', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/trees?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
            layer: 'trees',
            features: [{ id: 'node/9', type: 'tree', leafType: 'broadleaved', position: [9.881, 47.281] }],
        });
    });

    it('returns the avalanche barriers in the box', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/avalanche-barriers?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
            layer: 'avalanche-barriers',
            features: [
                {
                    id: 'way/10',
                    line: [
                        [9.882, 47.282],
                        [9.883, 47.282],
                    ],
                },
            ],
        });
    });

    it('returns the main roads in the box (FR-FEAT-014)', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/roads?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
            layer: 'roads',
            features: [
                {
                    id: 'way/12',
                    roadClass: 'secondary',
                    line: [
                        [9.884, 47.284],
                        [9.885, 47.284],
                    ],
                },
            ],
        });
    });

    it.each([
        ['peaks', { id: 'node/13', kind: 'peak', position: [9.882, 47.282], name: 'Hoher Fraßen', elevationM: 1979 }],
        ['places', { id: 'node/14', kind: 'village', name: 'Damüls', position: [9.883, 47.283] }],
        [
            'pois',
            {
                id: 'node/15',
                category: 'gastronomy',
                kind: 'restaurant',
                position: [9.884, 47.283],
                name: 'Uga Alp',
                cuisines: ['regional'],
            },
        ],
        [
            'paths',
            {
                id: 'way/16',
                pathClass: 'track',
                line: [
                    [9.885, 47.285],
                    [9.886, 47.285],
                ],
            },
        ],
    ])('returns the %s in the box (FR-FEAT-015 to 018)', async (layer, feature) => {
        const response = await (await createApp()).inject({ url: `/api/v1/layers/${layer}?bbox=9.87,47.27,9.89,47.29` });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({ layer, features: [feature] });
    });

    it('returns the cliffs in the box', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/cliffs?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
            layer: 'cliffs',
            features: [
                {
                    id: 'way/11',
                    line: [
                        [9.884, 47.284],
                        [9.885, 47.284],
                    ],
                },
            ],
        });
    });

    it('returns the dams in the box', async () => {
        const response = await (await createApp()).inject({ url: '/api/v1/layers/dams?bbox=9.87,47.27,9.89,47.29' });

        expect(response.statusCode).toBe(200);
        expect(response.json()).toMatchObject({
            layer: 'dams',
            features: [
                {
                    id: 'way/12',
                    ring: [
                        [9.886, 47.284],
                        [9.887, 47.284],
                        [9.887, 47.2841],
                    ],
                },
            ],
        });
    });

    it.each([
        ['/api/v1/layers/unknown?bbox=9.87,47.27,9.89,47.29', 400],
        ['/api/v1/layers/constructor?bbox=9.87,47.27,9.89,47.29', 400],
        ['/api/v1/layers/buildings', 400],
        ['/api/v1/layers/buildings?bbox=9,47,9.9,47.9', 422],
    ])('rejects %s with %i', async (url, status) => {
        const response = await (await createApp()).inject({ url });

        expect(response.statusCode).toBe(status);
        expect(response.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
    });

    it('answers 502 when the OSM source fails', async () => {
        const failing = new FakeOsmElementSource();
        failing.failing = true;

        const response = await (
            await createApp(readyIndex(), undefined, failing)
        ).inject({
            url: '/api/v1/layers/buildings?bbox=9.87,47.27,9.89,47.29',
        });

        expect(response.statusCode).toBe(502);
        expect(response.json().type).toContain('layer-unavailable');
    });
});
