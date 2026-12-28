import type { WeatherProvider } from './weather';

/** How probable enough natural snow for skiing is in a ski area, from the past winters (FR-SNOW-001). */
export interface SnowReliability {
    /** Percentage of the days from December to March on which `RUN_SHARE_PERCENT` of the runs have at least `SNOW_DAY_CM` of snow. */
    readonly snowDaysPercent: number;
}

/** Enough snow on the ground for skiing. */
export const SNOW_DAY_CM = 30;
/** Most of the runs: so many at least are to have enough snow. */
export const RUN_SHARE_PERCENT = 70;

export const MAX_SNOWFLAKES = 5;
/** Percentages of the days from which a ski area gets 2, 3, 4 and 5 snowflakes (ADR-0054). */
const SNOWFLAKE_PERCENTS = [25, 50, 75, 90] as const;
const RATING_NAMES = ['Very low', 'Low', 'Medium', 'High', 'Very high'] as const;

/** The rating, from 1 to `MAX_SNOWFLAKES`. */
export const snowflakesOf = ({ snowDaysPercent }: SnowReliability): number =>
    1 + SNOWFLAKE_PERCENTS.filter((percent) => snowDaysPercent >= percent).length;

export const snowRatingName = (snowflakes: number): string => RATING_NAMES[snowflakes - 1]!;

/** On how many days, rounded as fits an estimate (FR-SNOW-002): `about 7 of 10 days`. */
export function describeSnowDays({ snowDaysPercent }: SnowReliability): string {
    const ofTen = Math.round(snowDaysPercent / 10);
    if (ofTen === 0) return 'hardly any day';
    return ofTen === 10 ? 'nearly all days' : `about ${ofTen} of 10 days`;
}

/** The snow depth on a day of the season over the past winters, in cm. */
export interface UsualSnowDepth {
    readonly medianCm: number;
    /** Six of ten winters lie between these. */
    readonly lowCm: number;
    readonly highCm: number;
}

/** A measuring station of any network. */
export interface SnowStation {
    readonly station: string;
    readonly elevationM: number;
    /** From the centre of the ski area's lifts. */
    readonly distanceKm: number;
    readonly provider: WeatherProvider;
}

/** The snow depths of the past winters. */
export interface UsualSnowSeason {
    /** Day by day from the start of the season to its end. */
    readonly depths: readonly UsualSnowDepth[];
    /** `2016/17` to `2025/26` */
    readonly firstWinter: string;
    readonly lastWinter: string;
    /** The comparable station where they were measured, if not at the same one. */
    readonly substitute?: SnowStation;
}

/** The snow depth at a measuring station through the season. */
export interface SnowSeason extends SnowStation {
    /** The first day of the current season, `2026-11-01`. */
    readonly startsOn: string;
    /** The current season from its first day until now; `undefined` for days without a value. */
    readonly currentCm: readonly (number | undefined)[];
    /** Missing if there are too few past winters. */
    readonly usual?: UsualSnowSeason;
}

/** From November to April. */
export const SEASON_DAYS = 181;

/** Days without a value between two that have one. */
export interface SeasonGap {
    /** The day before it and the one after it. */
    readonly from: number;
    readonly to: number;
}

/** The gaps between measured days; not what is missing before the first or after the last one. */
export function seasonGaps(depths: SnowSeason['currentCm']): SeasonGap[] {
    const measured = depths.flatMap((depth, day) => (depth === undefined ? [] : [day]));
    return measured.slice(1).flatMap((to, i) => (to - measured[i]! > 1 ? [{ from: measured[i]!, to }] : []));
}

/** The depth on a day in a gap, on the straight line between the days around it; `undefined` outside of gaps. */
export function interpolatedDepth(depths: SnowSeason['currentCm'], day: number): number | undefined {
    const gap = seasonGaps(depths).find(({ from, to }) => day > from && day < to);
    if (!gap) return undefined;
    const [before, after] = [depths[gap.from]!, depths[gap.to]!];
    return before + ((after - before) * (day - gap.from)) / (gap.to - gap.from);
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
