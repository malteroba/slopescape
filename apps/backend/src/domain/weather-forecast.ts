import type { SkiAreaStatistics } from './ski-area';
import type { WeatherProvider } from './snow-depth';

/** Forecast for a place at one elevation; times are local to the place. */
export interface PointForecast {
    readonly elevationM: number;
    readonly days: readonly { readonly date: string; readonly snowfallCm: number; readonly rainMm: number }[];
    readonly hours: readonly HourlyForecast[];
}

/** The temperature of the free air at a height above sea level. */
export interface AirTemperature {
    readonly elevationM: number;
    readonly celsius: number;
}

export interface HourlyForecast {
    /** `2026-12-24T09:00`. */
    readonly time: string;
    readonly cloudCoverPercent?: number;
    /** Above sea level. */
    readonly freezingLevelM?: number;
    /** By pressure level (hPa), whose height changes with the weather. */
    readonly temperatures?: ReadonlyMap<number, AirTemperature>;
}

export interface ForecastDay {
    /** `2026-12-24`, local to the ski area. */
    readonly date: string;
    /** New snow of the day at each of the forecast's elevations. */
    readonly snowfallCm: readonly number[];
    /** Rain of the day, without the snow, at each of the forecast's elevations. */
    readonly rainMm: readonly number[];
    /** Means of the hours in which the lifts usually run; missing if unknown. */
    readonly cloudCoverPercent?: number;
    readonly freezingLevelM?: number;
    /** The lowest first; missing if fewer than two heights are known. */
    readonly temperatures?: readonly AirTemperature[];
}

export interface WeatherForecast {
    /** The highest and the lowest point of the ski area, or only one if they are close or unknown. */
    readonly elevationsM: readonly number[];
    readonly days: readonly ForecastDay[];
    readonly updatedAt: Date;
    readonly provider: WeatherProvider;
}

/** Closer elevations get the same forecast. */
const MIN_ELEVATION_DIFFERENCE_M = 150;
const FIRST_HOUR = 8;
const LAST_HOUR = 16;
/** The elevations to ask a forecast for, the highest first; empty if unknown. */
export function forecastElevations(statistics: SkiAreaStatistics | undefined): number[] {
    const { minElevationM: min, maxElevationM: max } = statistics ?? {};
    if (max === undefined) return [];
    return min !== undefined && max - min >= MIN_ELEVATION_DIFFERENCE_M ? [max, min] : [max];
}

/** Joins the forecasts of the elevations, the highest first; clouds, freezing level and temperatures are those of the first. */
export function toForecastDays(points: readonly PointForecast[]): ForecastDay[] {
    const [first] = points;
    if (!first) return [];
    return first.days.map(({ date }, i) => {
        const hours = first.hours.filter(({ time }) => {
            const hour = Number(time.slice(11, 13));
            return time.startsWith(date) && hour >= FIRST_HOUR && hour <= LAST_HOUR;
        });
        const cloudCoverPercent = mean(hours.map((hour) => hour.cloudCoverPercent));
        const freezingLevelM = mean(hours.map((hour) => hour.freezingLevelM));
        const temperatures = airTemperatures(hours);
        return {
            date,
            snowfallCm: points.map((point) => point.days[i]?.snowfallCm ?? 0),
            rainMm: points.map((point) => point.days[i]?.rainMm ?? 0),
            ...(cloudCoverPercent !== undefined && { cloudCoverPercent }),
            ...(freezingLevelM !== undefined && { freezingLevelM }),
            ...(temperatures.length > 1 && { temperatures }),
        };
    });
}

function airTemperatures(hours: readonly HourlyForecast[]): AirTemperature[] {
    const levels = new Set(hours.flatMap(({ temperatures }) => [...(temperatures?.keys() ?? [])]));
    return [...levels]
        .map((level) => {
            const readings = hours.flatMap(({ temperatures }) => temperatures?.get(level) ?? []);
            return { elevationM: mean(readings.map((r) => r.elevationM))!, celsius: mean(readings.map((r) => r.celsius))! };
        })
        .sort((a, b) => a.elevationM - b.elevationM);
}

function mean(values: readonly (number | undefined)[]): number | undefined {
    const known = values.filter((value) => value !== undefined);
    return known.length > 0 ? known.reduce((sum, value) => sum + value, 0) / known.length : undefined;
}
