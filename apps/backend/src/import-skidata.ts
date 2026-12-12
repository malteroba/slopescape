import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { ConsoleLogger } from '@/adapters/out/logging/console-logger';
import { loadConfig, loadEnvFileIfExists } from '@/config/config';
import { RegionLimits } from '@/domain/region-limits';
import { createSkiData } from '@/ski-data-composition';

/** Imports the ski-area catalog once (`npm run import:skidata`). */
loadEnvFileIfExists(new URL('../.env', import.meta.url));
const config = loadConfig();
const limits = new RegionLimits(config.MAX_REGION_AREA_KM2, config.MAX_GRID_SIZE);
const log = new ConsoleLogger();
const { importSkiData } = createSkiData(config, new FileSystemBlobCache(config.CACHE_DIR), limits, log);

const startedAt = Date.now();
const result = await importSkiData.execute();
const durationMs = Date.now() - startedAt;
log.info(`Ski data import finished in ${durationMs} ms: ${JSON.stringify(result)}`, { ...result, durationMs });
