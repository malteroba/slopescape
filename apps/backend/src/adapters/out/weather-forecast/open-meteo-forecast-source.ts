import { z } from 'zod';
import { CallBudget, type CallLimit } from '@/adapters/out/http/call-budget';
import { HttpStatusError, JsonClient, type JsonClientOptions } from '@/adapters/out/http/json-client';
import type { WeatherForecastSource } from '@/application/ports/weather-forecast-source';
import type { GeoPoint } from '@/domain/bounding-box';
import type { AirTemperature, PointForecast } from '@/domain/weather-forecast';

const DAYS = 7;
const MINUTE_MS = 60 * 1000;
/** Below the 600 a minute and 5,000 an hour of the terms; those per day are configured. */
const SHORT_LIMITS: readonly CallLimit[] = [
    { calls: 500, perMs: MINUTE_MS },
    { calls: 4_500, perMs: 60 * MINUTE_MS },
];
/** Not 429: asking again at once only makes it worse. */
const RETRYABLE_STATUS: ReadonlySet<number> = new Set([502, 503, 504]);

/** About 100, 800, 1,500, 1,900 and 3,000 m above sea level. */
const PRESSURE_LEVELS_HPA = [1000, 925, 850, 800, 700] as const;
const DAILY = ['snowfall_sum', 'rain_sum', 'showers_sum'];
const HOURLY = [
    'cloud_cover',
    'freezing_level_height',
    ...PRESSURE_LEVELS_HPA.flatMap((level) => [`temperature_${level}hPa`, `geopotential_height_${level}hPa`]),
];
/** By the terms, every ten variables beyond the first ten count as another call, in fractions. */
const CALLS_PER_PLACE = Math.max(1, (DAILY.length + HOURLY.length) / 10);

const valuesSchema = z.array(z.number().nullable());
const forecastSchema = z.object({
    elevation: z.number(),
    daily: z.object({
        time: z.array(z.string()),
        snowfall_sum: valuesSchema,
        rain_sum: valuesSchema,
        showers_sum: valuesSchema,
    }),
    hourly: z
        .object({ time: z.array(z.string()), cloud_cover: valuesSchema, freezing_level_height: valuesSchema })
        // the pressure levels
        .catchall(valuesSchema),
});
/** One place is answered as an object, several as an array. */
const responseSchema = z.union([z.array(forecastSchema), forecastSchema.transform((forecast) => [forecast])]);

/**
 * Forecasts of Open-Meteo, which combines the models of the national weather services and adapts them to the elevation
 * asked for. Free without a key for non-commercial use, fewer than 10,000 calls a day; every elevation counts as `CALLS_PER_PLACE`.
 * A budget keeps the calls below that, and after an HTTP 429 it is not asked for a while (NFR-RESIL-002).
 */
export class OpenMeteoForecastSource implements WeatherForecastSource {
    readonly provider = { name: 'Open-Meteo', url: 'https://open-meteo.com/' };
    private readonly client: JsonClient;
    private readonly budget: CallBudget;

    constructor(private readonly options: JsonClientOptions & { baseUrl: string; maxCallsPerDay: number; now?: () => number }) {
        this.client = new JsonClient('open-meteo', { ...options, retry: { retryableStatus: RETRYABLE_STATUS, ...options.retry } });
        const perDay = { calls: options.maxCallsPerDay, perMs: 24 * 60 * MINUTE_MS };
        this.budget = new CallBudget('open-meteo', [...SHORT_LIMITS, perDay], options.now);
    }

    async read({ lon, lat }: GeoPoint, elevationsM: readonly number[]): Promise<PointForecast[]> {
        const places = Math.max(1, elevationsM.length);
        const repeated = (value: string): string => Array.from({ length: places }, () => value).join(',');
        const params = new URLSearchParams({
            latitude: repeated(lat.toFixed(4)),
            longitude: repeated(lon.toFixed(4)),
            ...(elevationsM.length > 0 && { elevation: elevationsM.map((elevation) => Math.round(elevation)).join(',') }),
            daily: DAILY.join(','),
            hourly: HOURLY.join(','),
            timezone: 'auto',
            forecast_days: String(DAYS),
        });
        const forecasts = await this.ask(
            `${this.options.baseUrl.replace(/\/$/, '')}/v1/forecast?${params.toString()}`,
            places * CALLS_PER_PLACE
        );
        return forecasts.map(({ elevation, daily, hourly }, i) => ({
            elevationM: elevationsM[i] ?? elevation,
            days: daily.time.map((date, day) => ({
                date,
                snowfallCm: daily.snowfall_sum[day] ?? 0,
                // Open-Meteo does not count showers as rain
                rainMm: (daily.rain_sum[day] ?? 0) + (daily.showers_sum[day] ?? 0),
            })),
            hours: hourly.time.map((time, hour) => {
                const cloudCoverPercent = hourly.cloud_cover[hour] ?? undefined;
                const freezingLevelM = hourly.freezing_level_height[hour] ?? undefined;
                const temperatures = temperaturesAt(hourly, hour);
                return {
                    time,
                    ...(cloudCoverPercent !== undefined && { cloudCoverPercent }),
                    ...(freezingLevelM !== undefined && { freezingLevelM }),
                    ...(temperatures.size > 0 && { temperatures }),
                };
            }),
        }));
    }

    private async ask(url: string, calls: number): Promise<z.infer<typeof responseSchema>> {
        this.budget.take(calls);
        try {
            const forecasts = await this.client.read(url, responseSchema);
            this.budget.succeeded();
            return forecasts;
        } catch (error) {
            if (error instanceof HttpStatusError && error.status === 429) this.budget.pause(error.retryAfterMs);
            throw error;
        }
    }
}

function temperaturesAt(hourly: Readonly<Record<string, readonly unknown[]>>, hour: number): Map<number, AirTemperature> {
    const readings = PRESSURE_LEVELS_HPA.flatMap((level): [number, AirTemperature][] => {
        const celsius = hourly[`temperature_${level}hPa`]?.[hour];
        const elevationM = hourly[`geopotential_height_${level}hPa`]?.[hour];
        return typeof celsius === 'number' && typeof elevationM === 'number' ? [[level, { elevationM, celsius }]] : [];
    });
    return new Map(readings);
}
