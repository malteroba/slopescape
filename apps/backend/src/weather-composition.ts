import { AvalancheReportSnowDepthSource } from '@/adapters/out/snow-depth/avalanche-report-snow-depth-source';
import { DwdSnowDepthSource } from '@/adapters/out/snow-depth/dwd-snow-depth-source';
import { GeoSphereSnowDepthArchive } from '@/adapters/out/snow-depth/geosphere-snow-depth-archive';
import { GeoSphereSnowDepthSource } from '@/adapters/out/snow-depth/geosphere-snow-depth-source';
import { MeteoFranceSnowDepthSource } from '@/adapters/out/snow-depth/meteo-france-snow-depth-source';
import { MeteoSwissSnowDepthSource } from '@/adapters/out/snow-depth/meteoswiss-snow-depth-source';
import { MeteotrentinoSnowDepthSource } from '@/adapters/out/snow-depth/meteotrentino-snow-depth-source';
import { SlfSnowDepthSource } from '@/adapters/out/snow-depth/slf-snow-depth-source';
import { SnotelSnowDepthSource } from '@/adapters/out/snow-depth/snotel-snow-depth-source';
import { OpenMeteoForecastSource } from '@/adapters/out/weather-forecast/open-meteo-forecast-source';
import type { Logger } from '@/application/ports/logger';
import type { SnowDepthArchive } from '@/application/ports/snow-depth-archive';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import type { AppConfig, SnowDepthSourceId } from '@/config/config';

export interface WeatherSources {
    forecast: WeatherForecastSource;
    snowDepths: SnowDepthSource[];
}

/** The forecast and the measuring networks of the configuration (ADR-0043). */
export function createWeatherSources(config: AppConfig, log: Logger): WeatherSources {
    const options = { userAgent: config.TILE_USER_AGENT, log };
    // one request at a time to each network (NFR-RESIL-002)
    const networkOptions = { ...options, maxParallel: 1 };
    const networks: Record<SnowDepthSourceId, () => SnowDepthSource> = {
        'slf': () => new SlfSnowDepthSource(networkOptions),
        'meteoswiss': () => new MeteoSwissSnowDepthSource(networkOptions),
        'geosphere': () => new GeoSphereSnowDepthSource(networkOptions),
        'avalanche-report': () => new AvalancheReportSnowDepthSource(networkOptions),
        'meteotrentino': () => new MeteotrentinoSnowDepthSource(networkOptions),
        'dwd': () => new DwdSnowDepthSource(networkOptions),
        'meteo-france': () => new MeteoFranceSnowDepthSource(networkOptions),
        'snotel': () => new SnotelSnowDepthSource(networkOptions),
    };
    return {
        forecast: new OpenMeteoForecastSource({
            ...options,
            baseUrl: config.OPEN_METEO_URL,
            maxCallsPerDay: config.OPEN_METEO_MAX_CALLS_PER_DAY,
        }),
        snowDepths: config.SNOW_DEPTH_SOURCES.map((id) => networks[id]()),
    };
}

/** The past winters of the networks that offer them, for `npm run import:snowdepths` (ADR-0055). */
export function createSnowDepthArchives(config: AppConfig, log: Logger): SnowDepthArchive[] {
    return [new GeoSphereSnowDepthArchive({ userAgent: config.TILE_USER_AGENT, log, maxParallel: 1 })];
}
