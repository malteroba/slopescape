import { buildServer } from '@/adapters/in/http/server';
import { CopernicusCogTileSource } from '@/adapters/out/copernicus/copernicus-cog-tile-source';
import { TerrainService } from '@/application/services/terrain-service';
import { loadConfig } from '@/config/config';
import { RegionLimits } from '@/domain/region-limits';

const config = loadConfig();
const limits = new RegionLimits(config.MAX_REGION_AREA_KM2, config.MAX_GRID_SIZE);
const terrainService = new TerrainService(new CopernicusCogTileSource(config.COPERNICUS_BASE_URL), limits);

const app = buildServer({ getTerrain: terrainService }, { logger: true });
await app.listen({ port: config.PORT, host: config.HOST });
