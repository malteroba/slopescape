import { buildServer } from '@/adapters/in/http/server';
import { PeriodicImportScheduler } from '@/adapters/in/scheduler/periodic-import-scheduler';
import { CopernicusCogTileSource } from '@/adapters/out/copernicus/copernicus-cog-tile-source';
import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { SharpWebpEncoder } from '@/adapters/out/sharp/sharp-webp-encoder';
import { StaticRegionCatalog } from '@/adapters/out/static/static-region-catalog';
import { BASEMAP_ORTHO, OPENSNOWMAP_PISTES, S2CLOUDLESS_2016 } from '@/adapters/out/xyz/map-tile-providers';
import { XyzMapTileSource } from '@/adapters/out/xyz/xyz-map-tile-source';
import { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';
import { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { GetTextureUseCase } from '@/application/usecases/get-texture-use-case';
import { loadConfig } from '@/config/config';
import { RegionLimits } from '@/domain/region-limits';
import { createSkiData } from '@/ski-data-composition';

const config = loadConfig();
const limits = new RegionLimits(config.MAX_REGION_AREA_KM2, config.MAX_GRID_SIZE);
const cache = new FileSystemBlobCache(config.CACHE_DIR);
const elevation = new CopernicusCogTileSource(config.COPERNICUS_BASE_URL, cache);

const tileOptions = { userAgent: config.TILE_USER_AGENT };
const ortho = new XyzMapTileSource(BASEMAP_ORTHO, cache, tileOptions);
const sentinel = new XyzMapTileSource(S2CLOUDLESS_2016, cache, tileOptions);
const pistes = new XyzMapTileSource(OPENSNOWMAP_PISTES, cache, tileOptions);
const aerial = [ortho, sentinel];
const skiData = createSkiData(config, cache, limits);

const app = buildServer(
    {
        getTerrain: new GetTerrainUseCase(elevation, limits),
        getRegions: new GetRegionsUseCase(new StaticRegionCatalog()),
        getAttributions: new GetAttributionsUseCase([elevation, ortho, sentinel, pistes, skiData.source]),
        getTexture: new GetTextureUseCase(
            {
                'aerial': { base: aerial, overlays: [] },
                'aerial-pistes': { base: aerial, overlays: [pistes] },
            },
            new SharpWebpEncoder(),
            cache,
            limits,
            { maxTextureSize: config.MAX_TEXTURE_SIZE }
        ),
        searchSkiAreas: skiData.searchSkiAreas,
        getSkiArea: skiData.getSkiArea,
    },
    { logger: true }
);
await app.listen({ port: config.PORT, host: config.HOST });

if (config.SKI_IMPORT_ENABLED) {
    new PeriodicImportScheduler(skiData.importSkiData, app.log, config.SKI_IMPORT_INTERVAL_HOURS * 3_600_000).start();
}
