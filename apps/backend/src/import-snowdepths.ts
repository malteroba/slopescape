import { fileURLToPath } from 'node:url';
import { BlobCacheSkiAreaCatalog } from '@/adapters/out/blobcache/blob-cache-ski-area-catalog';
import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { ConsoleLogger } from '@/adapters/out/logging/console-logger';
import { SqliteDatabase } from '@/adapters/out/sqlite/sqlite-database';
import { SqliteSnowDepthStore } from '@/adapters/out/sqlite/sqlite-snow-depth-store';
import { ImportSnowDepthsUseCase } from '@/application/usecases/import-snow-depths-use-case';
import { loadConfig, loadEnvFileIfExists } from '@/config/config';
import { startOfWinters } from '@/domain/snow-depth';
import { createSnowDepthArchives } from '@/weather-composition';

/** The rating counts the last ten complete winters (ADR-0054). */
const WINTERS = 10;

/**
 * Adds the past snow depths of a measuring network to the database (`npm run import:snowdepths -- <network> [year]`, ADR-0055),
 * by default of the last ten winters and the current one, or from the winter that begins in `year`. Needs the ski-area catalog
 * (`npm run import:skidata`).
 */
loadEnvFileIfExists(new URL('../.env', import.meta.url));
const [network, year] = process.argv.slice(2);
const log = new ConsoleLogger();
const config = loadConfig();
const archives = createSnowDepthArchives(config, log);
const archive = archives.find(({ id }) => id === network);
if (!archive || (year !== undefined && !/^(19|20)\d\d$/.test(year))) {
    log.error(`Usage: npm run import:snowdepths -- <${archives.map(({ id }) => id).join(' | ')}> [first year, e.g. 2016]`);
    process.exit(1);
}
const from = year === undefined ? startOfWinters(new Date(), WINTERS) : new Date(Date.UTC(Number(year), 7));
const database = new SqliteDatabase(config.DATABASE_FILE, fileURLToPath(new URL('../migrations', import.meta.url)));
const catalog = new BlobCacheSkiAreaCatalog(new FileSystemBlobCache(config.CACHE_DIR));

const startedAt = Date.now();
try {
    const result = await new ImportSnowDepthsUseCase(catalog, new SqliteSnowDepthStore(database), log).execute(archive, from);
    const durationMs = Date.now() - startedAt;
    const since = from.toISOString().slice(0, 10);
    log.info(
        `Imported ${result.measurements} snow depths of ${result.stations} stations since ${since} into ${config.DATABASE_FILE} in ${Math.round(durationMs / 1000)} s`,
        { ...result, durationMs }
    );
} finally {
    database.close();
}
