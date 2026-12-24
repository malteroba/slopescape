import { AvalancheReportSnowDepthSource } from '@/adapters/out/avalanchereport/avalanche-report-snow-depth-source';
import { DwdSnowDepthSource } from '@/adapters/out/dwd/dwd-snow-depth-source';
import { GeoSphereSnowDepthSource } from '@/adapters/out/geosphere/geosphere-snow-depth-source';
import { MeteoFranceSnowDepthSource } from '@/adapters/out/meteofrance/meteo-france-snow-depth-source';
import { MeteoSwissSnowDepthSource } from '@/adapters/out/meteoswiss/meteoswiss-snow-depth-source';
import { MeteotrentinoSnowDepthSource } from '@/adapters/out/meteotrentino/meteotrentino-snow-depth-source';
import { OpenMeteoForecastSource } from '@/adapters/out/openmeteo/open-meteo-forecast-source';
import { SlfSnowDepthSource } from '@/adapters/out/slf/slf-snow-depth-source';
import { SnotelSnowDepthSource } from '@/adapters/out/snotel/snotel-snow-depth-source';
import type { Logger } from '@/application/ports/logger';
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
    const networks: Record<SnowDepthSourceId, () => SnowDepthSource> = {
        'slf': () => new SlfSnowDepthSource(options),
        'meteoswiss': () => new MeteoSwissSnowDepthSource(options),
        'geosphere': () => new GeoSphereSnowDepthSource(options),
        'avalanche-report': () => new AvalancheReportSnowDepthSource(options),
        'meteotrentino': () => new MeteotrentinoSnowDepthSource(options),
        'dwd': () => new DwdSnowDepthSource(options),
        'meteo-france': () => new MeteoFranceSnowDepthSource(options),
        'snotel': () => new SnotelSnowDepthSource(options),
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
