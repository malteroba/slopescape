import type { JsonClientOptions } from '@/adapters/out/http/json-client';
import { AvalancheReportSnowDepthArchive } from '@/adapters/out/snow-depth/avalanche-report-snow-depth-archive';
import { AvalancheReportSnowDepthSource } from '@/adapters/out/snow-depth/avalanche-report-snow-depth-source';
import { ChmiSnowDepthArchive } from '@/adapters/out/snow-depth/chmi-snow-depth-archive';
import { ChmiSnowDepthSource } from '@/adapters/out/snow-depth/chmi-snow-depth-source';
import { DwdSnowDepthArchive } from '@/adapters/out/snow-depth/dwd-snow-depth-archive';
import { DwdSnowDepthSource } from '@/adapters/out/snow-depth/dwd-snow-depth-source';
import { EhydSnowDepthArchive } from '@/adapters/out/snow-depth/ehyd-snow-depth-archive';
import { GeoSphereSnowDepthArchive } from '@/adapters/out/snow-depth/geosphere-snow-depth-archive';
import { GeoSphereSnowDepthSource } from '@/adapters/out/snow-depth/geosphere-snow-depth-source';
import { GhcnDailySnowDepthArchive } from '@/adapters/out/snow-depth/ghcn-daily-snow-depth-archive';
import { LombardySnowDepthArchive } from '@/adapters/out/snow-depth/lombardy-snow-depth-archive';
import { MetNorwaySnowDepthArchive } from '@/adapters/out/snow-depth/met-norway-snow-depth-archive';
import { MetNorwaySnowDepthSource } from '@/adapters/out/snow-depth/met-norway-snow-depth-source';
import { MeteoFranceSnowDepthArchive } from '@/adapters/out/snow-depth/meteo-france-snow-depth-archive';
import { MeteoFranceSnowDepthSource } from '@/adapters/out/snow-depth/meteo-france-snow-depth-source';
import { MeteoHubSnowDepthSource } from '@/adapters/out/snow-depth/meteohub-snow-depth-source';
import { MeteoSwissSnowDepthArchive } from '@/adapters/out/snow-depth/meteoswiss-snow-depth-archive';
import { MeteoSwissSnowDepthSource } from '@/adapters/out/snow-depth/meteoswiss-snow-depth-source';
import { MeteotrentinoSnowDepthArchive } from '@/adapters/out/snow-depth/meteotrentino-snow-depth-archive';
import { MeteotrentinoSnowDepthSource } from '@/adapters/out/snow-depth/meteotrentino-snow-depth-source';
import { SlfSnowDepthArchive } from '@/adapters/out/snow-depth/slf-snow-depth-archive';
import { SlfSnowDepthSource } from '@/adapters/out/snow-depth/slf-snow-depth-source';
import { SmhiSnowDepthArchive } from '@/adapters/out/snow-depth/smhi-snow-depth-archive';
import { SmhiSnowDepthSource } from '@/adapters/out/snow-depth/smhi-snow-depth-source';
import { SnotelSnowDepthArchive } from '@/adapters/out/snow-depth/snotel-snow-depth-archive';
import { SnotelSnowDepthSource } from '@/adapters/out/snow-depth/snotel-snow-depth-source';
import { OpenMeteoForecastSource } from '@/adapters/out/weather-forecast/open-meteo-forecast-source';
import type { Logger } from '@/application/ports/logger';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import { ConcurrencyLimiter } from '@/application/services/concurrency-limiter';
import { type AppConfig, SNOW_DEPTH_SOURCE_IDS, type SnowDepthArchiveId, type SnowDepthSourceId } from '@/config/config';

export interface WeatherSources {
    forecast: WeatherForecastSource;
    snowDepths: SnowDepthSource[];
    /** The archives switched on, of the networks in `snowDepths` and of those without current values. */
    snowDepthArchives: SnowDepthArchive[];
}

/** The forecast and the measuring networks of the configuration (ADR-0043). */
export function createWeatherSources(config: AppConfig, log: Logger): WeatherSources {
    const options = { userAgent: config.TILE_USER_AGENT, log };
    // one request at a time to each network (NFR-RESIL-002)
    const networkOptions = (): JsonClientOptions => ({ ...options, limiter: new ConcurrencyLimiter(1) });
    // shared by the current values and the archive of a network
    const geosphere = networkOptions();
    const slf = networkOptions();
    const dwd = networkOptions();
    const meteoFrance = networkOptions();
    const meteoSwiss = networkOptions();
    const meteotrentino = networkOptions();
    const avalancheReport = networkOptions();
    const snotel = networkOptions();
    const smhi = networkOptions();
    const chmi = networkOptions();
    const clientId = config.MET_NORWAY_CLIENT_ID;
    const metNorway = { ...networkOptions(), clientId: clientId ?? '' };
    const sourceIds = config.SNOW_DEPTH_SOURCES.filter((id) => id !== 'met-norway' || clientId);
    if (sourceIds.length < config.SNOW_DEPTH_SOURCES.length) {
        log.info('No snow depths from MET Norway: MET_NORWAY_CLIENT_ID is not set (specs/10-configuration.md)');
    }
    const networks: Record<SnowDepthSourceId, () => SnowDepthSource> = {
        'slf': () => new SlfSnowDepthSource(slf),
        'meteoswiss': () => new MeteoSwissSnowDepthSource(meteoSwiss),
        'geosphere': () => new GeoSphereSnowDepthSource(geosphere),
        'avalanche-report': () => new AvalancheReportSnowDepthSource(avalancheReport),
        'meteotrentino': () => new MeteotrentinoSnowDepthSource(meteotrentino),
        'dwd': () => new DwdSnowDepthSource(dwd),
        'meteo-france': () => new MeteoFranceSnowDepthSource(meteoFrance),
        'snotel': () => new SnotelSnowDepthSource(snotel),
        'smhi': () => new SmhiSnowDepthSource(smhi),
        'chmi': () => new ChmiSnowDepthSource(chmi),
        'meteohub': () => new MeteoHubSnowDepthSource(networkOptions()),
        'met-norway': () => new MetNorwaySnowDepthSource(metNorway),
    };
    const archives: Record<SnowDepthArchiveId, () => SnowDepthArchive> = {
        'geosphere': () => new GeoSphereSnowDepthArchive(geosphere),
        'slf': () => new SlfSnowDepthArchive(slf),
        'dwd': () => new DwdSnowDepthArchive(dwd),
        'meteo-france': () => new MeteoFranceSnowDepthArchive(meteoFrance),
        'meteoswiss': () => new MeteoSwissSnowDepthArchive(meteoSwiss),
        'ehyd': () => new EhydSnowDepthArchive(networkOptions()),
        'meteotrentino': () => new MeteotrentinoSnowDepthArchive(meteotrentino),
        'avalanche-report': () => new AvalancheReportSnowDepthArchive(avalancheReport),
        'snotel': () => new SnotelSnowDepthArchive(snotel),
        'ghcn-daily': () => new GhcnDailySnowDepthArchive(networkOptions()),
        'smhi': () => new SmhiSnowDepthArchive(smhi),
        'chmi': () => new ChmiSnowDepthArchive(chmi),
        'arpa-lombardia': () => new LombardySnowDepthArchive(networkOptions()),
        'met-norway': () => new MetNorwaySnowDepthArchive(metNorway),
    };
    return {
        forecast: new OpenMeteoForecastSource({
            ...options,
            baseUrl: config.OPEN_METEO_URL,
            maxCallsPerDay: config.OPEN_METEO_MAX_CALLS_PER_DAY,
        }),
        snowDepths: sourceIds.map((id) => networks[id]()),
        snowDepthArchives: config.SNOW_DEPTH_ARCHIVES.filter((id) => !isSourceId(id) || sourceIds.includes(id)).map((id) => archives[id]()),
    };
}

const isSourceId = (id: SnowDepthArchiveId): id is Extract<SnowDepthArchiveId, SnowDepthSourceId> =>
    (SNOW_DEPTH_SOURCE_IDS as readonly string[]).includes(id);
