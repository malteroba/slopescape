import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { loadConfig, loadEnvFileIfExists } from '@/config/config';
import { RegionLimits } from '@/domain/region-limits';
import { createSkiData } from '@/ski-data-composition';

/** Imports the ski-area catalog once (`npm run import:skidata`). */
loadEnvFileIfExists(new URL('../.env', import.meta.url));
const config = loadConfig();
const limits = new RegionLimits(config.MAX_REGION_AREA_KM2, config.MAX_GRID_SIZE);
const { importSkiData } = createSkiData(config, new FileSystemBlobCache(config.CACHE_DIR), limits);

const startedAt = Date.now();
const result = await importSkiData.execute();
console.info({ ...result, durationMs: Date.now() - startedAt });
