import { MIN_WINTERS, RATED_WINTERS } from './snow-reliability';

/** The snow depth on a day of the season in the past winters. */
export interface UsualSnowDepth {
    readonly medianCm: number;
    /** Six of ten winters lie between these. */
    readonly lowCm: number;
    readonly highCm: number;
}

/** The current snow depths at a station, day by day from the first of November. */
export interface SnowSeason {
    /** `2026-11-01` */
    readonly startsOn: string;
    /** Until now; `undefined` for days without a value. */
    readonly currentCm: readonly (number | undefined)[];
}

/** The snow depths at a station in the past winters, day by day through the season. */
export interface UsualSeason {
    readonly depths: readonly UsualSnowDepth[];
    /** The past winters, by the years they began in. */
    readonly firstWinter: number;
    readonly lastWinter: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NOVEMBER = 10;
/** Until the end of April. */
const SEASON_DAYS = 181;
/** The days around a day count too: ten values alone make a jagged line. */
const SMOOTHING_DAYS = 3;
const RECENT_DAYS = 7;
const MIN_COMPARED_DAYS = 20;
/** With less snow a few centimetres would be a large share. */
const MIN_COMPARED_CM = 20;
const LOW = 0.2;
const HIGH = 0.8;

/** The year in which the season began that is running, or was the last one. */
export const seasonYear = (now: Date): number => (now.getUTCMonth() >= NOVEMBER ? now.getUTCFullYear() : now.getUTCFullYear() - 1);

/** The first day of the season that is running, or was the last one. */
export const startOfSeason = (now: Date): string => dayOfSeason(seasonYear(now), 0);

/** The days of that season until now. */
export const daysOfSeason = (now: Date): number =>
    Math.min(SEASON_DAYS, Math.floor((now.getTime() - Date.parse(startOfSeason(now))) / DAY_MS) + 1);

/** The first day that `usualSeason` needs. */
export const firstSeasonDay = (now: Date): string => dayOfSeason(seasonYear(now) - RATED_WINTERS, 0);

/** @param depthsCm By day, `2026-12-28`. */
export function currentSeason(depthsCm: ReadonlyMap<string, number>, now: Date): SnowSeason {
    return { startsOn: startOfSeason(now), currentCm: depthsOfSeason(depthsCm, seasonYear(now)).slice(0, daysOfSeason(now)) };
}

/**
 * @param depthsCm By day, `2026-12-28`.
 * @returns `undefined` if any part of the season was measured in fewer than six winters.
 */
export function usualSeason(depthsCm: ReadonlyMap<string, number>, now: Date): UsualSeason | undefined {
    const year = seasonYear(now);
    const winters = Array.from({ length: RATED_WINTERS }, (_, i) => depthsOfSeason(depthsCm, year - RATED_WINTERS + i));
    const usual: UsualSnowDepth[] = [];
    for (let day = 0; day < SEASON_DAYS; day++) {
        const around = winters
            .map((depths) =>
                depths.slice(Math.max(0, day - SMOOTHING_DAYS), day + SMOOTHING_DAYS + 1).filter((depth) => depth !== undefined)
            )
            .filter((depths) => depths.length > 0);
        if (around.length < MIN_WINTERS) return undefined;
        const sorted = around.flat().sort((a, b) => a - b);
        usual.push({ lowCm: quantile(sorted, LOW), medianCm: quantile(sorted, 0.5), highCm: quantile(sorted, HIGH) });
    }
    return { depths: usual, firstWinter: year - RATED_WINTERS, lastWinter: year - 1 };
}

/**
 * How much the snow depths at two stations differ on the days measured at both, as a share of the depth.
 *
 * @returns `undefined` if there are too few days with snow to compare.
 */
export function differenceOf(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): number | undefined {
    let days = 0;
    let difference = 0;
    let sum = 0;
    for (const [day, depth] of a) {
        const other = b.get(day);
        // they agree on every day of the summer
        if (other === undefined || (depth === 0 && other === 0)) continue;
        days++;
        difference += Math.abs(depth - other);
        sum += (depth + other) / 2;
    }
    return days < MIN_COMPARED_DAYS ? undefined : difference / Math.max(sum, days * MIN_COMPARED_CM);
}

/** Whether the station still measures: some have stopped, others report a few days late. */
export const hasCurrentDepths = ({ currentCm }: SnowSeason): boolean => currentCm.slice(-RECENT_DAYS).some((depth) => depth !== undefined);

const depthsOfSeason = (depthsCm: ReadonlyMap<string, number>, year: number): (number | undefined)[] =>
    Array.from({ length: SEASON_DAYS }, (_, day) => depthsCm.get(dayOfSeason(year, day)));

const dayOfSeason = (year: number, day: number): string => new Date(Date.UTC(year, NOVEMBER, 1 + day)).toISOString().slice(0, 10);

/** Between the two nearest values. */
function quantile(sorted: readonly number[], share: number): number {
    const position = (sorted.length - 1) * share;
    const below = sorted[Math.floor(position)]!;
    return below + (sorted[Math.ceil(position)]! - below) * (position % 1);
}
