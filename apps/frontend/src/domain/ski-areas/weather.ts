/** Who the data comes from, to be named and linked next to it. */
export interface WeatherProvider {
    name: string;
    url: string;
}

/** The snow depth at a measuring station (FR-WEATHER-002). */
export interface SnowMeasurement {
    station: string;
    elevationM: number;
    distanceKm: number;
    depthCm: number;
    measuredAt: Date;
    provider: WeatherProvider;
}

/** The temperature of the free air at a height above sea level. */
export interface AirTemperature {
    elevationM: number;
    celsius: number;
}

export interface ForecastDay {
    /** `2026-12-24`, local to the ski area. */
    date: string;
    /** New snow at each of the forecast's elevations. */
    snowfallCm: readonly number[];
    /** Rain at each of the forecast's elevations, without the snow. */
    rainMm: readonly number[];
    /** By day, while the lifts run; missing if unknown. */
    cloudCoverPercent?: number;
    freezingLevelM?: number;
    /** By day too, the lowest first, linear in between and beyond; two at least, missing if unknown. */
    temperatures?: readonly AirTemperature[];
}

/** The weather of the next days (FR-WEATHER-001). */
export interface WeatherForecast {
    /** The highest and the lowest point of the ski area, or only one. */
    elevationsM: readonly number[];
    /** Today first. */
    days: readonly ForecastDay[];
    updatedAt: Date;
    provider: WeatherProvider;
}

export type Sky = 'sunny' | 'partly cloudy' | 'cloudy' | 'rain' | 'snow' | 'rain and snow';

const MIN_SNOW_DAY_CM = 1;
const MIN_RAIN_DAY_MM = 1;
const MAX_SUNNY_PERCENT = 30;
const MAX_PARTLY_CLOUDY_PERCENT = 70;

/** What the icon of a day shows, rain and snow at any of the elevations; `undefined` if it is dry and the clouds are unknown. */
export function skyOf({ snowfallCm, rainMm, cloudCoverPercent }: ForecastDay): Sky | undefined {
    const snows = Math.max(0, ...snowfallCm) >= MIN_SNOW_DAY_CM;
    const rains = Math.max(0, ...rainMm) >= MIN_RAIN_DAY_MM;
    if (snows) return rains ? 'rain and snow' : 'snow';
    if (rains) return 'rain';
    if (cloudCoverPercent === undefined) return undefined;
    if (cloudCoverPercent < MAX_SUNNY_PERCENT) return 'sunny';
    return cloudCoverPercent < MAX_PARTLY_CLOUDY_PERCENT ? 'partly cloudy' : 'cloudy';
}

/** New snow of all days at the highest elevation of the forecast. */
export const totalSnowfallCm = ({ days }: WeatherForecast): number => days.reduce((sum, { snowfallCm }) => sum + (snowfallCm[0] ?? 0), 0);

/** `Fri`; the date is already local to the ski area. */
export const weekday = (date: string): string =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });

/** When the values were measured, seen from `now`: `today, 12:00`, `yesterday, 18:00 and today, 06:00`. */
export function describeTimes(times: readonly Date[], now: Date): string {
    const byDay = new Map<string, Set<string>>();
    for (const time of times) {
        const day = describeDay(time, now);
        byDay.set(day, (byDay.get(day) ?? new Set()).add(clock(time)));
    }
    return [...byDay].map(([day, clocks]) => `${day}, ${[...clocks].join(' and ')}`).join(' and ');
}

export const clock = (time: Date): string => time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function describeDay(time: Date, now: Date): string {
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (time.toDateString() === now.toDateString()) return 'today';
    if (time.toDateString() === yesterday.toDateString()) return 'yesterday';
    return time.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
