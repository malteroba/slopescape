import type { GeoPoint } from './bounding-box';

/** How probable enough natural snow for skiing is in a ski area, from the past winters (ADR-0054). */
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
/** With fewer measured days from December to March a station cannot have enough complete winters. */
export const MIN_WINTER_DAYS = MIN_WINTERS * WINTER_MONTHS.length * MIN_MEASURED_DAYS;

/** Stations at this distance and height of the runs say something about them directly. */
export const NEARBY_KM = 30;
export const SIMILAR_HEIGHT_M = 250;
/** Stations up to here show how the snow increases with the elevation; near ones count more. */
export const CURVE_DISTANCE_KM = 80;
const MIN_CURVE_STATIONS = 8;
const CURVE_REACH_KM = 40;
/** Weight of the farthest stations, so that a few near ones do not bend the curve on their own. */
const CURVE_MIN_WEIGHT = 0.01;
/** Above the highest station the curve is only followed so far. */
const MAX_EXTRAPOLATION_M = 300;
/** How far the difference of a station from the curve reaches. */
const DIFFERENCE_REACH_KM = 20;
const DIFFERENCE_REACH_M = 400;
/** Damps the correction by a single station. */
const DIFFERENCE_DAMPING = 0.5;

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

/**
 * Estimates the snow reliability at the height of the runs from the stations of the surroundings (ADR-0054): a curve over the
 * elevation, corrected by what stations nearby and at a similar height differ from it.
 *
 * @returns `undefined` without a station near the ski area at a similar height, or with too few for the curve (FR-SNOW-003).
 */
export function estimateSnowReliability(
    place: GeoPoint,
    elevationM: number,
    stations: readonly StationWinters[]
): SnowReliability | undefined {
    const around = stations
        .map((station) => ({ ...station, km: roughDistanceKm(place, station.location) }))
        .filter(({ km }) => km < CURVE_DISTANCE_KM);
    const hasNearby = around.some((station) => station.km <= NEARBY_KM && Math.abs(station.elevationM - elevationM) <= SIMILAR_HEIGHT_M);
    if (!hasNearby || around.length < MIN_CURVE_STATIONS) return undefined;

    const highestM = Math.max(...around.map((station) => station.elevationM));
    const curveElevationM = Math.min(elevationM, highestM + MAX_EXTRAPOLATION_M);
    const curveWeights = around.map(({ km }) => Math.exp(-((km / CURVE_REACH_KM) ** 2)) + CURVE_MIN_WEIGHT);
    const differenceWeights = around.map(
        (station) =>
            Math.exp(-((station.km / DIFFERENCE_REACH_KM) ** 2)) *
            Math.exp(-(((station.elevationM - elevationM) / DIFFERENCE_REACH_M) ** 2))
    );
    const damped = differenceWeights.reduce((sum, weight) => sum + weight, DIFFERENCE_DAMPING);
    const snowDaysByMonth = WINTER_MONTHS.map((_, month) => {
        const shares = around.map((station) => station.snowDaysByMonth[month]!);
        const curve = fitCurve(
            around.map((station) => station.elevationM),
            shares,
            curveWeights
        );
        const difference = around.reduce((sum, station, i) => sum + differenceWeights[i]! * (shares[i]! - curve(station.elevationM)), 0);
        return Math.min(1, Math.max(0, curve(curveElevationM) + difference / damped));
    });
    return { elevationM, snowDays: averageByDays(snowDaysByMonth), snowDaysByMonth };
}

function averageByDays(shares: readonly number[]): number {
    const days = WINTER_MONTHS.reduce((sum, month) => sum + month.days, 0);
    return WINTER_MONTHS.reduce((sum, month, i) => sum + month.days * shares[i]!, 0) / days;
}

/** Exact enough for weights, and thousands of ski areas are compared with thousands of stations. */
function roughDistanceKm(a: GeoPoint, b: GeoPoint): number {
    const lon = (a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180);
    return Math.hypot(lon, a.lat - b.lat) * KM_PER_DEGREE;
}

/** Weighted least squares with a parabola, as a function of x. */
function fitCurve(xs: readonly number[], ys: readonly number[], weights: readonly number[]): (x: number) => number {
    // centred kilometres keep the equations well-conditioned
    const centre = xs.reduce((sum, x) => sum + x, 0) / xs.length;
    const termsOf = (x: number): [number, number, number] => {
        const scaled = (x - centre) / 1000;
        return [1, scaled, scaled ** 2];
    };
    const rows = [0, 1, 2].map(() => [0, 0, 0, 0]);
    for (const [i, x] of xs.entries()) {
        const terms = termsOf(x);
        for (const [r, row] of rows.entries()) {
            for (const [c, term] of terms.entries()) row[c]! += weights[i]! * terms[r]! * term;
            row[3]! += weights[i]! * terms[r]! * ys[i]!;
        }
    }
    // solvable too if all stations are at the same height
    for (const [r, row] of rows.entries()) row[r]! += 1e-9;
    const [a, b, c] = solve(rows);
    return (x) => {
        const terms = termsOf(x);
        return a * terms[0] + b * terms[1] + c * terms[2];
    };
}

/** Gauss-Jordan elimination of three equations, each with its right side as the last number. */
function solve(rows: number[][]): [number, number, number] {
    for (let c = 0; c < 3; c++) {
        const pivot = rows.reduce((best, row, r) => (r >= c && Math.abs(row[c]!) > Math.abs(rows[best]![c]!) ? r : best), c);
        [rows[c], rows[pivot]] = [rows[pivot]!, rows[c]!];
        for (let r = 0; r < 3; r++) {
            if (r === c) continue;
            const factor = rows[r]![c]! / rows[c]![c]!;
            for (let k = c; k < 4; k++) rows[r]![k]! -= factor * rows[c]![k]!;
        }
    }
    return [0, 1, 2].map((r) => rows[r]![3]! / rows[r]![r]!) as [number, number, number];
}
