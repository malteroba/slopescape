import { z } from 'zod';
import { JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import type { GeoPoint } from '@/domain/bounding-box';
import type { PointForecast } from '@/domain/weather-forecast';

const DAYS = 7;

const forecastSchema = z.object({
    elevation: z.number(),
    daily: z.object({ time: z.array(z.string()), snowfall_sum: z.array(z.number().nullable()) }),
    hourly: z.object({
        time: z.array(z.string()),
        cloud_cover: z.array(z.number().nullable()),
        freezing_level_height: z.array(z.number().nullable()),
    }),
});
/** One place is answered as an object, several as an array. */
const responseSchema = z.union([z.array(forecastSchema), forecastSchema.transform((forecast) => [forecast])]);

/**
 * Forecasts of Open-Meteo, which combines the models of the national weather services and adapts them to the elevation
 * asked for. Free without a key for non-commercial use, fewer than 10,000 calls a day; every elevation counts as a call.
 */
export class OpenMeteoForecastSource implements WeatherForecastSource {
    readonly attribution = 'Weather data by Open-Meteo.com (CC BY 4.0)';
    readonly provider = { name: 'Open-Meteo', url: 'https://open-meteo.com/' };
    private readonly client: JsonClient;

    constructor(private readonly options: JsonClientOptions & { baseUrl: string }) {
        this.client = new JsonClient('open-meteo', options);
    }

    async read({ lon, lat }: GeoPoint, elevationsM: readonly number[]): Promise<PointForecast[]> {
        const repeated = (value: string): string => Array.from({ length: Math.max(1, elevationsM.length) }, () => value).join(',');
        const params = new URLSearchParams({
            latitude: repeated(lat.toFixed(4)),
            longitude: repeated(lon.toFixed(4)),
            ...(elevationsM.length > 0 && { elevation: elevationsM.map((elevation) => Math.round(elevation)).join(',') }),
            daily: 'snowfall_sum',
            hourly: 'cloud_cover,freezing_level_height',
            timezone: 'auto',
            forecast_days: String(DAYS),
        });
        const forecasts = await this.client.read(
            `${this.options.baseUrl.replace(/\/$/, '')}/v1/forecast?${params.toString()}`,
            responseSchema
        );
        return forecasts.map(({ elevation, daily, hourly }, i) => ({
            elevationM: elevationsM[i] ?? elevation,
            days: daily.time.map((date, day) => ({ date, snowfallCm: daily.snowfall_sum[day] ?? 0 })),
            hours: hourly.time.map((time, hour) => {
                const cloudCoverPercent = hourly.cloud_cover[hour] ?? undefined;
                const freezingLevelM = hourly.freezing_level_height[hour] ?? undefined;
                return {
                    time,
                    ...(cloudCoverPercent !== undefined && { cloudCoverPercent }),
                    ...(freezingLevelM !== undefined && { freezingLevelM }),
                };
            }),
        }));
    }
}
