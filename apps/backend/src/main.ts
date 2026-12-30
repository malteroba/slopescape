import { fileURLToPath } from 'node:url';
import { FastifyLogger } from '@/adapters/in/http/fastify-logger';
import { buildServer } from '@/adapters/in/http/server';
import { CacheCleanupScheduler } from '@/adapters/in/scheduler/cache-cleanup-scheduler';
import { PeriodicImportScheduler } from '@/adapters/in/scheduler/periodic-import-scheduler';
import { SnowDepthScheduler } from '@/adapters/in/scheduler/snow-depth-scheduler';
import { CopernicusElevationSource } from '@/adapters/out/elevation/copernicus-elevation-source';
import { MapterhornElevationSource } from '@/adapters/out/elevation/mapterhorn-elevation-source';
import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { FileSystemLegalPageStore } from '@/adapters/out/filesystem/file-system-legal-page-store';
import { ConsoleLogger } from '@/adapters/out/logging/console-logger';
import { OverpassElementSource } from '@/adapters/out/overpass/overpass-element-source';
import { SharpWebpEncoder } from '@/adapters/out/sharp/sharp-webp-encoder';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';
import { SqliteSnowDepthStore } from '@/adapters/out/sqlite/sqlite-snow-depth-store';
import { SqliteSnowHistory } from '@/adapters/out/sqlite/sqlite-snow-history';
import {
    BADEN_WUERTTEMBERG_ORTHO,
    BASEMAP_ORTHO,
    BAVARIA_ORTHO,
    CUZK_ORTHO,
    GSI_ORTHO,
    GUGIK_ORTHO,
    IGN_ORTHO,
    OPENTOPOMAP,
    PNOA,
    S2CLOUDLESS_2016,
    SOUTH_TYROL_ORTHO,
    SWISSIMAGE,
    TERRAIN_LIGHT,
    USGS_IMAGERY,
    USGS_IMAGERY_ALASKA,
    ZBGIS_ORTHO,
} from '@/adapters/out/xyz/map-tile-providers';
import { XyzMapTileSource, type XyzProviderConfig } from '@/adapters/out/xyz/xyz-map-tile-source';
import type { ElevationSource } from '@/application/ports/elevation-source';
import { SnowRatings } from '@/application/services/snow-ratings';
import { CleanUpCacheUseCase } from '@/application/usecases/clean-up-cache-use-case';
import { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';
import { GetBaseMapTileUseCase } from '@/application/usecases/get-base-map-tile-use-case';
import { GetLegalPageUseCase } from '@/application/usecases/get-legal-page-use-case';
import { GetMapLayerUseCase } from '@/application/usecases/get-map-layer-use-case';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { GetSnowSeasonUseCase } from '@/application/usecases/get-snow-season-use-case';
import { GetStatusUseCase } from '@/application/usecases/get-status-use-case';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { GetTextureUseCase } from '@/application/usecases/get-texture-use-case';
import { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import { ImportSnowDepthsUseCase } from '@/application/usecases/import-snow-depths-use-case';
import { ListLegalPagesUseCase } from '@/application/usecases/list-legal-pages-use-case';
import { ListSnowDepthsUseCase } from '@/application/usecases/list-snow-depths-use-case';
import { RateSnowReliabilityUseCase } from '@/application/usecases/rate-snow-reliability-use-case';
import { RefreshMapLayerUseCase } from '@/application/usecases/refresh-map-layer-use-case';
import { daysToMs, loadConfig, loadEnvFileIfExists } from '@/config/config';
import { RegionLimits } from '@/domain/region-limits';
import { MAP_LAYERS } from '@/map-layers';
import { createSkiData } from '@/ski-data-composition';
import { createWeatherSources } from '@/weather-composition';

// `apps/backend/.env` and below `apps/backend/migrations`, from `src/main.ts` and the bundled `dist/main.mjs` alike.
loadEnvFileIfExists(new URL('../.env', import.meta.url));
const config = loadConfig();
const log = new ConsoleLogger();
const limits = new RegionLimits(config.MAX_REGION_AREA_KM2, config.MAX_GRID_SIZE);
const cache = new FileSystemBlobCache(config.CACHE_DIR);
const elevationSources: Record<(typeof config.ELEVATION_SOURCES)[number], () => ElevationSource> = {
    'mapterhorn': () =>
        new MapterhornElevationSource(cache, {
            baseUrl: config.MAPTERHORN_URL,
            userAgent: config.TILE_USER_AGENT,
            log,
            cacheTtlMs: daysToMs(config.TERRAIN_CACHE_DAYS),
        }),
    'copernicus-glo30': () => new CopernicusElevationSource(config.COPERNICUS_BASE_URL, cache, log),
};
const elevation = config.ELEVATION_SOURCES.map((id) => elevationSources[id]());

const tileOptions = { userAgent: config.TILE_USER_AGENT, log };
// providers whose tiles expire (tile usage policies) use the configured lifetime; imagery stays forever
const withTileLifetime = (provider: XyzProviderConfig): XyzProviderConfig =>
    provider.cacheTtlMs === undefined ? provider : { ...provider, cacheTtlMs: daysToMs(config.MAP_TILE_CACHE_DAYS) };
// every pixel from the first source with imagery there: national and regional orthophotos, then the global satellite
// mosaic; SWISSIMAGE comes last of them because outside Switzerland it delivers coarse imagery instead of none, and
// Poland after its neighbours because its imagery ends in a black band beyond the border
const aerial = [
    BASEMAP_ORTHO,
    BAVARIA_ORTHO,
    BADEN_WUERTTEMBERG_ORTHO,
    SOUTH_TYROL_ORTHO,
    IGN_ORTHO,
    CUZK_ORTHO,
    ZBGIS_ORTHO,
    GUGIK_ORTHO,
    PNOA,
    USGS_IMAGERY,
    USGS_IMAGERY_ALASKA,
    GSI_ORTHO,
    SWISSIMAGE,
    S2CLOUDLESS_2016,
].map((provider) => new XyzMapTileSource(withTileLifetime(provider), cache, tileOptions));
const topo = new XyzMapTileSource(withTileLifetime(OPENTOPOMAP), cache, tileOptions);
const baseMap = new XyzMapTileSource(withTileLifetime(TERRAIN_LIGHT), cache, tileOptions);
const skiData = createSkiData(config, cache, limits, log);
const database = new SqliteDatabase(config.DATABASE_FILE, fileURLToPath(new URL('../migrations', import.meta.url)));
const snowDepthStore = new SqliteSnowDepthStore(database);
const snowHistory = new SqliteSnowHistory(database);
const snowRatings = new SnowRatings();
const weather = createWeatherSources(config, log);
const getSnowDepth = new GetSnowDepthUseCase(skiData.index, weather.snowDepths, snowDepthStore);
const overpass = new OverpassElementSource({ urls: config.OVERPASS_URLS, userAgent: config.TILE_USER_AGENT, log });
const getMapLayer = new GetMapLayerUseCase(MAP_LAYERS, overpass, cache, limits, {
    elementsCacheTtlMs: daysToMs(config.OSM_ELEMENTS_CACHE_DAYS),
    featuresCacheTtlMs: daysToMs(config.MAP_LAYER_CACHE_DAYS),
});

const getLegalPage = new GetLegalPageUseCase(new FileSystemLegalPageStore(config.LEGAL_DIR), {
    ...(config.LEGAL_NOTICE_URL !== undefined && { 'legal-notice': config.LEGAL_NOTICE_URL }),
    ...(config.PRIVACY_URL !== undefined && { privacy: config.PRIVACY_URL }),
});
const app = await buildServer(
    {
        getTerrain: new GetTerrainUseCase(elevation, limits, { cache, cacheTtlMs: daysToMs(config.TERRAIN_CACHE_DAYS) }),
        getTexture: new GetTextureUseCase(
            {
                aerial: { base: aerial, note: 'Aerial imagery reprojected and combined by SlopeScape' },
                topo: { base: [topo] },
            },
            new SharpWebpEncoder(),
            cache,
            limits,
            { maxTextureSize: config.MAX_TEXTURE_SIZE, cacheTtlMs: daysToMs(config.TEXTURE_CACHE_DAYS) }
        ),
        searchSkiAreas: skiData.searchSkiAreas,
        listSkiAreas: skiData.listSkiAreas,
        listSnowDepths: new ListSnowDepthsUseCase(skiData.index, skiData.listSkiAreas, weather.snowDepths, snowDepthStore, log),
        snowRatings,
        getSkiArea: skiData.getSkiArea,
        getSkiAreaFeatures: skiData.getSkiAreaFeatures,
        getMapLayer,
        baseMap: {
            getTile: new GetBaseMapTileUseCase(baseMap),
            providerUrl: baseMap.urlTemplate,
            delivery: config.BASE_MAP_DELIVERY,
        },
        weather: {
            getForecast: new GetWeatherForecastUseCase(skiData.index, weather.forecast, log),
            getSnowSeason: new GetSnowSeasonUseCase(skiData.index, snowRatings, snowHistory, getSnowDepth),
            getSnowDepth,
        },
        getStatus: new GetStatusUseCase(overpass),
        legalPages: { list: new ListLegalPagesUseCase(getLegalPage), get: getLegalPage },
        ...(config.ADMIN_API_KEY !== undefined && {
            admin: {
                apiKey: config.ADMIN_API_KEY,
                refreshMapLayer: new RefreshMapLayerUseCase(skiData.getSkiArea, getMapLayer, log),
            },
        }),
    },
    { fastify: { loggerInstance: new FastifyLogger(log) }, staticDir: config.STATIC_DIR }
);
await app.listen({ port: config.PORT, host: config.HOST });

const keepMs = (lifetimeDays: number): number => daysToMs(Math.max(config.CACHE_CLEANUP_DAYS, lifetimeDays));
// not `osm/`, which may be filled from extracts, nor what the number of ski areas limits (ADR-0057)
const cacheCleanup = new CacheCleanupScheduler(
    new CleanUpCacheUseCase(
        cache,
        {
            'textures': keepMs(config.TEXTURE_CACHE_DAYS),
            'terrain': keepMs(config.TERRAIN_CACHE_DAYS),
            'mapterhorn': keepMs(config.TERRAIN_CACHE_DAYS),
            'layers': keepMs(config.MAP_LAYER_CACHE_DAYS),
            'map-tiles': keepMs(config.MAP_TILE_CACHE_DAYS),
        },
        log
    )
);
cacheCleanup.start();
const scheduler = config.SKI_IMPORT_ENABLED
    ? new PeriodicImportScheduler(skiData.importSkiData, log, config.SKI_IMPORT_INTERVAL_HOURS * 3_600_000)
    : undefined;
scheduler?.start();
const snowDepthScheduler = new SnowDepthScheduler(
    new CollectSnowDepthsUseCase(skiData.index, config.SNOW_DEPTH_COLLECTION_ENABLED ? weather.snowDepths : [], snowDepthStore, log),
    new ImportSnowDepthsUseCase(skiData.index, config.SNOW_DEPTH_ARCHIVE_ENABLED ? weather.snowDepthArchives : [], snowDepthStore, log),
    new RateSnowReliabilityUseCase(skiData.index, snowHistory, snowRatings, log),
    log
);
// also if nothing is read: the snow reliability comes from what is stored
snowDepthScheduler.start();

// Containers stop with SIGTERM; finish open requests instead of being killed after the grace period.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
        log.info(`Shutting down (${signal})`, { signal });
        cacheCleanup.stop();
        scheduler?.stop();
        snowDepthScheduler.stop();
        void app.close().then(() => {
            database.close();
            process.exit(0);
        });
    });
}
