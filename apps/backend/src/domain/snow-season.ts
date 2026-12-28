import { MIN_WINTERS, RATED_WINTERS } from './snow-reliability';

/** The snow depth on a day of the season in the past winters. */
export interface UsualSnowDepth {
    readonly medianCm: number;
    /** Six of ten winters lie between these. */
    readonly lowCm: number;
    readonly highCm: number;
}

/** The snow depth at a station through the season, day by day from the first of November. */
export interface SnowSeason {
    /** `2026-11-01` */
    readonly startsOn: string;
    readonly usual: readonly UsualSnowDepth[];
    /** Of the current season until now; `undefined` for days without a value. */
    readonly currentCm: readonly (number | undefined)[];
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
const LOW = 0.2;
const HIGH = 0.8;

/** The year in which the season began that is running, or was the last one. */
export const seasonYear = (now: Date): number => (now.getUTCMonth() >= NOVEMBER ? now.getUTCFullYear() : now.getUTCFullYear() - 1);

/** The first day that `describeSeason` needs. */
export const firstSeasonDay = (now: Date): string => dayOfSeason(seasonYear(now) - RATED_WINTERS, 0);

/**
 * The usual snow depth at a station and the current one.
 *
 * @param depthsCm By day, `2026-12-28`.
 * @returns `undefined` if any part of the season was measured in fewer than six winters.
 */
export function describeSeason(depthsCm: ReadonlyMap<string, number>, now: Date): SnowSeason | undefined {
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
    const startsOn = dayOfSeason(year, 0);
    const today = Math.floor((now.getTime() - Date.parse(startsOn)) / DAY_MS);
    return {
        startsOn,
        usual,
        currentCm: depthsOfSeason(depthsCm, year).slice(0, today + 1),
        firstWinter: year - RATED_WINTERS,
        lastWinter: year - 1,
    };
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
