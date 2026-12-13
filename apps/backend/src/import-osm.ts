import { join } from 'node:path';
import { FileSystemBlobCache } from '@/adapters/out/filesystem/file-system-blob-cache';
import { FileSystemElementSpool } from '@/adapters/out/filesystem/file-system-element-spool';
import { ConsoleLogger } from '@/adapters/out/logging/console-logger';
import { ElapsedTimeLogger } from '@/adapters/out/logging/elapsed-time-logger';
import { OsmiumExtractSource } from '@/adapters/out/osmium/osmium-extract-source';
import { ImportOsmExtractUseCase } from '@/application/usecases/import-osm-extract-use-case';
import { loadConfig, loadEnvFileIfExists } from '@/config/config';
import { MAP_LAYERS } from '@/map-layers';

/**
 * Fills the OSM tile cache of the map layers from an extract (`npm run import:osm -- <input>`, ADR-0020).
 * `<input>`: a Geofabrik region (`europe/austria`), a Geofabrik `-latest.osm.pbf` URL, or a local
 * `.osm.pbf` with a `.poly` boundary next to it. Needs osmium-tool.
 */
loadEnvFileIfExists(new URL('../.env', import.meta.url));
const input = process.argv[2];
const log = new ElapsedTimeLogger(new ConsoleLogger());
if (!input) {
    log.error('Usage: npm run import:osm -- <europe/austria | https://…-latest.osm.pbf | path/to/extract.osm.pbf>');
    process.exit(1);
}
const config = loadConfig();
const importOsm = new ImportOsmExtractUseCase(
    MAP_LAYERS,
    new OsmiumExtractSource({ extractDir: config.OSM_EXTRACT_DIR, userAgent: config.TILE_USER_AGENT, log }),
    new FileSystemElementSpool(join(config.OSM_EXTRACT_DIR, 'spool')),
    new FileSystemBlobCache(config.CACHE_DIR),
    log
);

const startedAt = Date.now();
const result = await importOsm.execute(input);
const durationMs = Date.now() - startedAt;
log.info(`OSM import finished in ${Math.round(durationMs / 1000)} s: ${JSON.stringify(result)}`, { ...result, durationMs });
