import { buildServer } from '@/adapters/in/http/server';
import { CopernicusCogTileSource } from '@/adapters/out/copernicus/copernicus-cog-tile-source';
import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { StaticRegionCatalog } from '@/adapters/out/static/static-region-catalog';
import { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';
import { GetRegionsUseCase } from '@/application/usecases/get-regions-use-case';
import { GetTerrainUseCase } from '@/application/usecases/get-terrain-use-case';
import { loadConfig } from '@/config/config';
import { RegionLimits } from '@/domain/region-limits';

const config = loadConfig();
const limits = new RegionLimits(config.MAX_REGION_AREA_KM2, config.MAX_GRID_SIZE);
const cache = new FileSystemBlobCache(config.CACHE_DIR);
const elevation = new CopernicusCogTileSource(config.COPERNICUS_BASE_URL, cache);

const app = buildServer(
    {
        getTerrain: new GetTerrainUseCase(elevation, limits),
        getRegions: new GetRegionsUseCase(new StaticRegionCatalog()),
        getAttributions: new GetAttributionsUseCase([elevation]),
    },
    { logger: true }
);
await app.listen({ port: config.PORT, host: config.HOST });
