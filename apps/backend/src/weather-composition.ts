import { AvalancheReportSnowDepthSource } from '@/adapters/out/snow-depth/avalanche-report-snow-depth-source';
import { DwdSnowDepthSource } from '@/adapters/out/snow-depth/dwd-snow-depth-source';
import { GeoSphereSnowDepthSource } from '@/adapters/out/snow-depth/geosphere-snow-depth-source';
import { MeteoFranceSnowDepthSource } from '@/adapters/out/snow-depth/meteo-france-snow-depth-source';
import { MeteoSwissSnowDepthSource } from '@/adapters/out/snow-depth/meteoswiss-snow-depth-source';
import { MeteotrentinoSnowDepthSource } from '@/adapters/out/snow-depth/meteotrentino-snow-depth-source';
import { SlfSnowDepthSource } from '@/adapters/out/snow-depth/slf-snow-depth-source';
import { SnotelSnowDepthSource } from '@/adapters/out/snow-depth/snotel-snow-depth-source';
import { OpenMeteoForecastSource } from '@/adapters/out/weather-forecast/open-meteo-forecast-source';
import type { Logger } from '@/application/ports/logger';
import type { SnowDepthSource } from '@/application/ports/snow-depth-source';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import { RecordingSnowDepthSource } from '@/application/services/recording-snow-depth-source';
import type { AppConfig, SnowDepthSourceId } from '@/config/config';

export interface WeatherSources {
    forecast: WeatherForecastSource;
    snowDepths: SnowDepthSource[];
}

/** The forecast and the measuring networks of the configuration (ADR-0043), whose values are stored (ADR-0055). */
export function createWeatherSources(config: AppConfig, snowDepthStore: SnowDepthStore, log: Logger): WeatherSources {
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
        snowDepths: config.SNOW_DEPTH_SOURCES.map((id) => new RecordingSnowDepthSource(networks[id](), snowDepthStore, log)),
    };
}
