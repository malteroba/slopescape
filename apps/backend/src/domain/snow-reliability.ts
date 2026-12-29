import type { GeoPoint } from './bounding-box';

/** How probable enough natural snow for skiing is in a ski area, from the past winters (ADR-0054, ADR-0056). */
export interface SnowReliability {
    /** The height above which 70 % of the length of its runs lie; at least so many have enough snow when there is enough here. */
    readonly elevationM: number;
    /** Share of the days with enough snow (0 to 1) from December to March. */
    readonly snowDays: number;
    /** The same for each of `WINTER_MONTHS`. */
    readonly snowDaysByMonth: readonly number[];
}

/** Of a month in the past at a measuring station. */
export interface MonthlySnowDays {
    /** `2026-12` */
    readonly month: string;
    /** Days with a measured depth. */
    readonly measuredDays: number;
    /** Those of them with at least `SNOW_DAY_CM`. */
    readonly snowDays: number;
}

/** What the past winters were like at a station: the share of days with enough snow for each of `WINTER_MONTHS`. */
export interface StationWinters {
    readonly location: GeoPoint;
    readonly elevationM: number;
    readonly snowDaysByMonth: readonly number[];
}

/** Enough snow on the ground for skiing. */
export const SNOW_DAY_CM = 30;
/** The share of the runs that is to have enough snow. */
export const RUN_SHARE = 0.7;
/** The last complete ones count. */
export const RATED_WINTERS = 10;
/** With fewer complete winters a single one says too much. */
export const MIN_WINTERS = 6;
/** December to March, with their days. */
const WINTER_MONTHS = [
    { month: 12, days: 31 },
    { month: 1, days: 31 },
    { month: 2, days: 28.25 },
    { month: 3, days: 31 },
] as const;
/** A month with fewer measured days is not complete. */
const MIN_MEASURED_DAYS = 26;

/** Stations up to here are used. */
export const SURROUNDINGS_KM = 80;
/** With fewer the increase with the elevation would be a guess. */
const MIN_STATIONS = 5;
/** More say hardly anything new, those that are farthest away in distance and height are left out. */
const MAX_STATIONS = 60;
/** This difference in height counts as much as a kilometre when they are chosen. */
const HEIGHT_PER_KM_M = 20;

/**
 * How the snow is expected to vary, on the logit scale (`toLogit`), ADR-0056. Chosen with stations estimated from the others; the results
 * hardly depend on the exact values.
 */
const MODEL = {
    /** Increase over 1000 m, and how much it varies from region to region (variance). */
    increasePerKm: 4,
    increaseVariance: 0.5,
    /** Of the snow in a region as a whole: hardly anything is known beforehand. */
    levelVariance: 9,
    /** Of places that differ from their region, and how fast they become unlike with distance and height. */
    localVariance: 1,
    reachKm: 100,
    reachM: 600,
    /** Of a station from its surroundings: wind, forest, slope, errors. */
    stationVariance: 0.3,
} as const;
/** Keeps shares of 0 and 1 finite on the logit scale. */
const LOGIT_MARGIN = 0.03;
/** No rating with a larger standard error on the logit scale: too few stations, or too far away or too different in height. */
const MAX_STANDARD_ERROR = 0.9;

const KM_PER_DEGREE = 111.2;

/** The winter of a month, by the year it began in; winters are kept apart in August. */
const winterOf = (year: number, month: number): number => (month >= 8 ? year : year - 1);

/**
 * The means of the last ten winters before `currentWinter` at a station (the year in which that began).
 *
 * @returns `undefined` with fewer than six complete winters.
 */
export function averageWinters(months: readonly MonthlySnowDays[], currentWinter: number): number[] | undefined {
    const winters = new Map<number, Map<number, number>>();
    for (const { month: name, measuredDays, snowDays } of months) {
        const [year, month] = name.split('-').map(Number) as [number, number];
        const winter = winterOf(year, month);
        if (measuredDays < MIN_MEASURED_DAYS || winter >= currentWinter || winter < currentWinter - RATED_WINTERS) continue;
        const shares = winters.get(winter) ?? new Map<number, number>();
        winters.set(winter, shares.set(month, snowDays / measuredDays));
    }
    const complete = [...winters.values()].filter((shares) => WINTER_MONTHS.every(({ month }) => shares.has(month)));
    if (complete.length < MIN_WINTERS) return undefined;
    return WINTER_MONTHS.map(({ month }) => complete.reduce((sum, shares) => sum + shares.get(month)!, 0) / complete.length);
}

/** A station as seen from the ski area. */
interface StationAround {
    readonly eastKm: number;
    readonly northKm: number;
    /** Above the runs. */
    readonly heightM: number;
    readonly snowDaysByMonth: readonly number[];
}

/**
 * Estimates the snow reliability at the height of the runs from the stations of the surroundings by kriging (ADR-0056): the more a
 * station is like the place of the runs, the more it counts, and stations close to each other share their weight.
 *
 * @returns `undefined` if the stations say too little about the place (FR-SNOW-003).
 */
export function estimateSnowReliability(
    place: GeoPoint,
    elevationM: number,
    stations: readonly StationWinters[]
): SnowReliability | undefined {
    const around = stationsAround(place, elevationM, stations);
    if (around.length < MIN_STATIONS) return undefined;
    const runs = { eastKm: 0, northKm: 0, heightM: 0 };
    const similarities = around.map((station) => similarity(station, runs));
    const matrix = around.map((a, i) => around.map((b, j) => similarity(a, b) + (i === j ? MODEL.stationVariance : 0)));
    const weights = solvePositiveDefinite(matrix, similarities);
    const explained = weights.reduce((sum, weight, i) => sum + weight * similarities[i]!, 0);
    if (Math.sqrt(similarity(runs, runs) - explained) > MAX_STANDARD_ERROR) return undefined;

    const snowDaysByMonth = WINTER_MONTHS.map((_, month) =>
        fromLogit(
            around.reduce(
                (sum, station, i) => sum + weights[i]! * (toLogit(station.snowDaysByMonth[month]!) - expectedIncrease(station.heightM)),
                0
            )
        )
    );
    return { elevationM, snowDays: averageByDays(snowDaysByMonth), snowDaysByMonth };
}

function stationsAround(place: GeoPoint, elevationM: number, stations: readonly StationWinters[]): StationAround[] {
    const kmPerDegreeEast = KM_PER_DEGREE * Math.cos((place.lat * Math.PI) / 180);
    return stations
        .map(({ location, elevationM: stationM, snowDaysByMonth }) => ({
            eastKm: (location.lon - place.lon) * kmPerDegreeEast,
            northKm: (location.lat - place.lat) * KM_PER_DEGREE,
            heightM: stationM - elevationM,
            snowDaysByMonth,
        }))
        .map((station) => ({ station, km: Math.hypot(station.eastKm, station.northKm) }))
        .filter(({ km }) => km < SURROUNDINGS_KM)
        .map(({ station, km }) => ({ station, difference: Math.hypot(km, station.heightM / HEIGHT_PER_KM_M) }))
        .sort((a, b) => a.difference - b.difference)
        .slice(0, MAX_STATIONS)
        .map(({ station }) => station);
}

/** The covariance of the snow at two places. */
function similarity(a: Omit<StationAround, 'snowDaysByMonth'>, b: Omit<StationAround, 'snowDaysByMonth'>): number {
    const km = Math.hypot(a.eastKm - b.eastKm, a.northKm - b.northKm);
    const local = Math.exp(-km / MODEL.reachKm - ((a.heightM - b.heightM) / MODEL.reachM) ** 2);
    return MODEL.levelVariance + (MODEL.increaseVariance * a.heightM * b.heightM) / 1e6 + MODEL.localVariance * local;
}

const expectedIncrease = (heightM: number): number => (MODEL.increasePerKm * heightM) / 1000;

/** On this scale the share increases about evenly with the elevation, though it levels off towards none and all of the days. */
const toLogit = (share: number): number => Math.log((share + LOGIT_MARGIN) / (1 - share + LOGIT_MARGIN));

function fromLogit(value: number): number {
    const odds = Math.exp(value);
    return Math.min(1, Math.max(0, (odds * (1 + LOGIT_MARGIN) - LOGIT_MARGIN) / (1 + odds)));
}

function averageByDays(shares: readonly number[]): number {
    const days = WINTER_MONTHS.reduce((sum, month) => sum + month.days, 0);
    return WINTER_MONTHS.reduce((sum, month, i) => sum + month.days * shares[i]!, 0) / days;
}

/** Solves `matrix · x = right` by a Cholesky decomposition; a covariance matrix is always positive definite. */
function solvePositiveDefinite(matrix: readonly (readonly number[])[], right: readonly number[]): number[] {
    const lower: number[][] = [];
    const x: number[] = [];
    for (const [i, row] of matrix.entries()) {
        const current: number[] = [];
        lower.push(current);
        for (let j = 0; j <= i; j++) {
            let rest = row[j]!;
            for (let k = 0; k < j; k++) rest -= current[k]! * lower[j]![k]!;
            current.push(i === j ? Math.sqrt(rest) : rest / lower[j]![j]!);
        }
        x.push((right[i]! - x.reduce((sum, value, k) => sum + value * current[k]!, 0)) / current[i]!);
    }
    for (let i = x.length - 1; i >= 0; i--) {
        for (let k = i + 1; k < x.length; k++) x[i]! -= lower[k]![i]! * x[k]!;
        x[i]! /= lower[i]![i]!;
    }
    return x;
}
