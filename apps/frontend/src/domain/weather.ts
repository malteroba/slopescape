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

export interface ForecastDay {
    /** `2026-12-24`, local to the ski area. */
    date: string;
    /** New snow at each of the forecast's elevations. */
    snowfallCm: readonly number[];
    /** By day, while the lifts run; missing if unknown. */
    cloudCoverPercent?: number;
    freezingLevelM?: number;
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

export type Sky = 'sunny' | 'partly cloudy' | 'cloudy' | 'snow';

const MIN_SNOW_DAY_CM = 1;
const MAX_SUNNY_PERCENT = 30;
const MAX_PARTLY_CLOUDY_PERCENT = 70;

/** What the icon of a day shows; `undefined` if the clouds are unknown. */
export function skyOf({ snowfallCm, cloudCoverPercent }: ForecastDay): Sky | undefined {
    if (Math.max(0, ...snowfallCm) >= MIN_SNOW_DAY_CM) return 'snow';
    if (cloudCoverPercent === undefined) return undefined;
    if (cloudCoverPercent < MAX_SUNNY_PERCENT) return 'sunny';
    return cloudCoverPercent < MAX_PARTLY_CLOUDY_PERCENT ? 'partly cloudy' : 'cloudy';
}

/** New snow of all days at the highest elevation of the forecast. */
export const totalSnowfallCm = ({ days }: WeatherForecast): number => days.reduce((sum, { snowfallCm }) => sum + (snowfallCm[0] ?? 0), 0);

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
