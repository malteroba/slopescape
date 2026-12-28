import type { BoundingBox, GeoArea, GeoPoint } from './bounding-box';
import { boxAround, distanceKm } from './geo-distance';
import type { SkiArea } from './ski-area';
import { daysOfSeason } from './snow-season';

/** Who measures, to be named and linked next to the values. */
export interface WeatherProvider {
    readonly name: string;
    readonly url: string;
}

/** The latest snow depth of a measuring station. */
export interface SnowMeasurement {
    /** The operator's own id of the station, stable and unique within the network. */
    readonly stationId: string;
    readonly station: string;
    readonly location: GeoPoint;
    readonly elevationM: number;
    readonly depthCm: number;
    readonly measuredAt: Date;
    readonly provider: WeatherProvider;
}

export interface StoredSnowMeasurement extends SnowMeasurement {
    /** Days of the current season with a value at this station. */
    readonly seasonDays: number;
}

/** How often a network has new values. */
export type PublishingInterval = 'hourly' | 'daily';

export interface NearbySnowMeasurement extends SnowMeasurement {
    /** From the centre of the lifts. */
    readonly distanceKm: number;
}

/** The snow depth on the mountain, at the height of the runs or above, and in the valley, where it is measured. */
export interface SnowDepths {
    readonly mountain?: NearbySnowMeasurement;
    readonly valley?: NearbySnowMeasurement;
}

const HOUR_MS = 60 * 60 * 1000;
/** Longitude the sun passes in an hour. */
const DEGREES_PER_HOUR = 15;
/** 11:00 UTC: the observers in Europe have reported, and DWD and Météo-France have published the day before. */
const COLLECTION_TIME_MS = 11 * HOUR_MS;
/** Networks with new values every hour are read more often than once a day, but not for each value. */
const COLLECTION_INTERVAL_MS: Readonly<Record<PublishingInterval, number>> = { hourly: 3 * HOUR_MS, daily: 24 * HOUR_MS };
const MAX_CLOCK_ERROR_MS = HOUR_MS;
/** How far a station outside the ski area may be from the centre of its lifts. */
const MAX_DISTANCE_KM = 10;
/** How far a station may be below the lowest or above the highest point of the ski area, or below the height of its runs. */
const ELEVATION_MARGIN_M = 100;
/** Older values say too little about today, e.g. of a broken station. Some networks publish the values of a morning only on the next day. */
const MAX_AGE_MS = 54 * HOUR_MS;
/** Changes the snow depth about as much as `MAX_DISTANCE_KM`, by comparing 1,500 stations. */
const SAME_DIFFERENCE_M = 200;
/** A second station is only worth showing at another elevation. */
const MIN_ELEVATION_DIFFERENCE_M = 150;
/** How far from a ski area stations say something about its snow reliability (ADR-0054). */
const COLLECTION_DISTANCE_KM = 30;
const MIN_MEASURED_SHARE = 0.5;
const MAX_PLAUSIBLE_DEPTH_CM = 1000;
/** A sensor without signal reports 0: not believed while a station that is not much higher has at least this much snow. */
const SNOW_NEARBY_CM = 20;

type MeasuredArea = Pick<SkiArea, 'anchor' | 'region' | 'statistics' | 'runElevationM'>;

/** Where stations for a ski area are looked for: around its lifts and in the whole ski area. */
export const snowStationBox = ({ anchor, region }: MeasuredArea): BoundingBox => boxAround(anchor, MAX_DISTANCE_KM).union(region);

/** Measurements from before that are not shown any more. */
export const oldestSnowMeasurement = (now: Date): Date => new Date(now.getTime() - MAX_AGE_MS);

/**
 * Where stations are collected (ADR-0055): around all ski areas where their stations are looked for, and around those with
 * downhill runs wide enough to estimate their snow reliability.
 */
export function snowCollectionArea(areas: readonly (MeasuredArea & Pick<SkiArea, 'activities'>)[]): GeoArea {
    const boxes = areas.map((area) =>
        area.activities.includes('downhill') ? boxAround(area.anchor, COLLECTION_DISTANCE_KM).union(area.region) : snowStationBox(area)
    );
    return { contains: (point) => boxes.some((box) => box.contains(point)) };
}

/** Winters are kept apart in August, when there is hardly any snow: the start of the `count` complete ones before the current one. */
export function startOfWinters(now: Date, count: number): Date {
    const august = 7;
    const current = now.getUTCMonth() >= august ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    return new Date(Date.UTC(current - count, august));
}

/** The last time at which a network was to be collected. */
export function latestCollectionTime(publishes: PublishingInterval, now: Date): Date {
    const interval = COLLECTION_INTERVAL_MS[publishes];
    return new Date(now.getTime() - ((now.getTime() - COLLECTION_TIME_MS) % interval));
}

/**
 * The measurements to show for a ski area (FR-WEATHER-002): first that of the station on the mountain that is the best in distance and
 * height, which stands for the ski area, then of the nearest one in the valley. Without one on the mountain only the best of the others.
 * One that has measured through the season comes before one with single days, which could not be shown in the chart (FR-SNOW-004).
 */
export function selectSnowMeasurements(
    area: MeasuredArea,
    candidates: readonly StoredSnowMeasurement[],
    now: Date
): NearbySnowMeasurement[] {
    const current = candidates.filter(
        (measurement) => hasPossibleDepth(measurement) && Math.abs(now.getTime() - measurement.measuredAt.getTime()) <= MAX_AGE_MS
    );
    const suitable = current
        .filter((measurement) => !isImplausibleZero(measurement, current) && hasElevationOf(area, measurement.elevationM))
        .map((measurement) => ({ ...measurement, distanceKm: distanceKm(area.anchor, measurement.location) }))
        .filter((measurement) => measurement.distanceKm <= MAX_DISTANCE_KM || area.region.contains(measurement.location))
        .sort((a, b) => a.distanceKm - b.distanceKm);
    const onMountain = suitable.filter((measurement) => isOnMountain(area, measurement));
    const possible = onMountain.length > 0 ? onMountain : suitable;
    const regular = possible.filter(({ seasonDays }) => seasonDays >= daysOfSeason(now) * MIN_MEASURED_SHARE);
    const [main] = (regular.length > 0 ? regular : possible).toSorted((a, b) => differenceFrom(area, a) - differenceFrom(area, b));
    if (!main) return [];
    if (onMountain.length === 0) return [main];
    const valley = suitable.find(
        (measurement) => !isOnMountain(area, measurement) && main.elevationM - measurement.elevationM >= MIN_ELEVATION_DIFFERENCE_M
    );
    return valley ? [main, valley] : [main];
}

/** The measurements of `selectSnowMeasurements` as mountain and valley. Neither if the elevation of the ski area is unknown. */
export function mountainAndValley(area: MeasuredArea, measurements: readonly NearbySnowMeasurement[]): SnowDepths {
    const mountain = measurements.find((measurement) => isOnMountain(area, measurement) === true);
    const valley = measurements.find((measurement) => isOnMountain(area, measurement) === false);
    return { ...(mountain && { mountain }), ...(valley && { valley }) };
}

/**
 * Whether a measurement is worth keeping (ADR-0055): a possible depth, and not from the future as of a station whose clock is
 * wrong. A doubtful 0 is kept, since only the stations nearby can tell.
 */
export const isRecordable = (measurement: SnowMeasurement, now: Date): boolean =>
    hasPossibleDepth(measurement) && measurement.measuredAt.getTime() <= now.getTime() + MAX_CLOCK_ERROR_MS;

/** The day of a measurement at its station, `2026-12-28`: by the position of the sun, which needs no time zones. */
export function measuringDay({ location, measuredAt }: Pick<SnowMeasurement, 'location' | 'measuredAt'>): string {
    const offsetHours = Math.round(location.lon / DEGREES_PER_HOUR);
    return new Date(measuredAt.getTime() + offsetHours * HOUR_MS).toISOString().slice(0, 10);
}

const hasPossibleDepth = ({ depthCm }: SnowMeasurement): boolean => depthCm >= 0 && depthCm <= MAX_PLAUSIBLE_DEPTH_CM;

function hasElevationOf({ statistics }: MeasuredArea, elevationM: number): boolean {
    const { minElevationM = -Infinity, maxElevationM = Infinity } = statistics ?? {};
    return elevationM >= minElevationM - ELEVATION_MARGIN_M && elevationM <= maxElevationM + ELEVATION_MARGIN_M;
}

/** Undefined if the elevation of the ski area is unknown. */
function middleOf({ statistics }: MeasuredArea): number | undefined {
    const { minElevationM, maxElevationM } = statistics ?? {};
    return minElevationM === undefined || maxElevationM === undefined ? undefined : (minElevationM + maxElevationM) / 2;
}

/**
 * On the mountain is what lies in the upper half of the ski area or about at the height above which most of its runs are.
 * Undefined if the elevation of the ski area is unknown.
 */
function isOnMountain(area: MeasuredArea, { elevationM }: SnowMeasurement): boolean | undefined {
    const middleM = middleOf(area);
    return middleM === undefined ? undefined : elevationM >= Math.min(middleM, (area.runElevationM ?? Infinity) - ELEVATION_MARGIN_M);
}

/** How little a station says about the runs: from its distance and its height above or below them. */
function differenceFrom(area: MeasuredArea, { distanceKm: km, elevationM }: NearbySnowMeasurement): number {
    const runsM = area.runElevationM ?? middleOf(area) ?? elevationM;
    return Math.hypot(km / MAX_DISTANCE_KM, (elevationM - runsM) / SAME_DIFFERENCE_M);
}

const isImplausibleZero = ({ depthCm, elevationM }: SnowMeasurement, others: readonly SnowMeasurement[]): boolean =>
    depthCm < 1 && others.some((other) => other.depthCm >= SNOW_NEARBY_CM && other.elevationM <= elevationM + ELEVATION_MARGIN_M);
