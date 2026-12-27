/** How reliably natural snow lies in a ski area over the season, from past winters. */
export interface SnowReliability {
    /** Days per season with at least `SNOW_DAY_CM`, on average. */
    readonly daysPerSeason: number;
    /** Seasons with at least `RELIABLE_DAYS` such days, of all `seasons`. */
    readonly reliableSeasons: number;
    readonly seasons: number;
}

/** Enough snow on the ground for skiing. */
export const SNOW_DAY_CM = 30;
/** So many days a season are the usual yardstick for a ski area with reliable snow. */
export const RELIABLE_DAYS = 100;

export const MAX_SNOWFLAKES = 5;
/** Days per season from which a ski area gets 2, 3, 4 and 5 snowflakes; four mean reliable snow. */
const SNOWFLAKE_DAYS = [40, 70, RELIABLE_DAYS, 150] as const;
const RATING_NAMES = ['Very low', 'Low', 'Medium', 'High', 'Very high'] as const;

/** The rating, from 1 to `MAX_SNOWFLAKES`. */
export const snowflakesOf = (daysPerSeason: number): number => 1 + SNOWFLAKE_DAYS.filter((days) => daysPerSeason >= days).length;

export const snowRatingName = (snowflakes: number): string => RATING_NAMES[snowflakes - 1]!;

/** Who measured the snow, to be named and linked next to it. */
export interface SnowSeasonProvider {
    readonly name: string;
    readonly url?: string;
}

/** The snow depth on a day of the season over the past winters, in cm. */
export interface UsualSnowDepth {
    readonly medianCm: number;
    /** Six of ten winters lie between these. */
    readonly lowCm: number;
    readonly highCm: number;
}

/** The snow depth of a ski area through the season, day by day. */
export interface SnowSeason {
    /** The first day of the current season, `2026-11-01`. */
    readonly startsOn: string;
    readonly usual: readonly UsualSnowDepth[];
    /** The current season from its first day until now. */
    readonly currentCm: readonly number[];
    /** The past winters, `2006/07` to `2025/26`. */
    readonly firstWinter: string;
    readonly lastWinter: string;
    readonly provider: SnowSeasonProvider;
}

const DAY_MS = 86_400_000;

/** The date of a day of the season, counted from 0. */
export const seasonDate = (startsOn: string, day: number): Date => new Date(Date.parse(`${startsOn}T00:00:00Z`) + day * DAY_MS);

/** The months of the season with the share of its days (0 to 1) at which each one starts and ends. */
export function seasonMonths(startsOn: string, days: number): { readonly month: Date; readonly start: number; readonly end: number }[] {
    const months: { month: Date; start: number; end: number }[] = [];
    for (let day = 0; day < days; day++) {
        const date = seasonDate(startsOn, day);
        if (day === 0 || date.getUTCDate() === 1) months.push({ month: date, start: day / days, end: 1 });
        if (day > 0 && date.getUTCDate() === 1) months.at(-2)!.end = day / days;
    }
    return months;
}
