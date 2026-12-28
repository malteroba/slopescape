import type { BoundingBox, GeoArea, GeoPoint } from './bounding-box';
import { boxAround, distanceKm } from './geo-distance';
import type { SkiArea } from './ski-area';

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

/** How often a network has new values. */
export type PublishingInterval = 'hourly' | 'daily';

export interface NearbySnowMeasurement extends SnowMeasurement {
    /** From the centre of the lifts. */
    readonly distanceKm: number;
}

/** The snow depth on the mountain (upper half of the ski area) and in the valley (lower half), where it is measured. */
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
/** How far a station may be below the lowest or above the highest point of the ski area. */
const ELEVATION_MARGIN_M = 100;
/** Older values say too little about today, e.g. of a broken station. Some networks publish the values of a morning only on the next day. */
const MAX_AGE_MS = 54 * HOUR_MS;
/** A second station is only worth showing at another elevation. */
const MIN_ELEVATION_DIFFERENCE_M = 150;
/** How far from a ski area stations say something about its snow reliability (ADR-0054). */
const COLLECTION_DISTANCE_KM = 30;
const MAX_PLAUSIBLE_DEPTH_CM = 1000;
/** A sensor without signal reports 0: not believed while a station that is not much higher has at least this much snow. */
const SNOW_NEARBY_CM = 20;

type MeasuredArea = Pick<SkiArea, 'anchor' | 'region' | 'statistics'>;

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
 * The measurements to show for a ski area (FR-WEATHER-002), the highest first: of the nearest suitable station and of the
 * nearest one at a clearly different elevation, if there is one, preferably so that one is on the mountain and one in the valley.
 */
export function selectSnowMeasurements(area: MeasuredArea, candidates: readonly SnowMeasurement[], now: Date): NearbySnowMeasurement[] {
    const current = candidates.filter(
        (measurement) => hasPossibleDepth(measurement) && Math.abs(now.getTime() - measurement.measuredAt.getTime()) <= MAX_AGE_MS
    );
    const suitable = current
        .filter((measurement) => !isImplausibleZero(measurement, current) && hasElevationOf(area, measurement.elevationM))
        .map((measurement) => ({ ...measurement, distanceKm: distanceKm(area.anchor, measurement.location) }))
        .filter((measurement) => measurement.distanceKm <= MAX_DISTANCE_KM || area.region.contains(measurement.location))
        .sort((a, b) => a.distanceKm - b.distanceKm);
    const nearest = suitable[0];
    if (!nearest) return [];
    const others = suitable.filter(({ elevationM }) => Math.abs(elevationM - nearest.elevationM) >= MIN_ELEVATION_DIFFERENCE_M);
    const other = others.find((measurement) => isOnMountain(area, measurement) !== isOnMountain(area, nearest)) ?? others[0];
    return (other ? [nearest, other] : [nearest]).sort((a, b) => b.elevationM - a.elevationM);
}

/**
 * The measurements of `selectSnowMeasurements` as mountain and valley, the nearer one if both are in the same half. Neither if
 * the elevation of the ski area is unknown.
 */
export function mountainAndValley(area: MeasuredArea, measurements: readonly NearbySnowMeasurement[]): SnowDepths {
    const nearestFirst = measurements.toSorted((a, b) => a.distanceKm - b.distanceKm);
    const mountain = nearestFirst.find((measurement) => isOnMountain(area, measurement) === true);
    const valley = nearestFirst.find((measurement) => isOnMountain(area, measurement) === false);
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
function isOnMountain({ statistics }: MeasuredArea, { elevationM }: SnowMeasurement): boolean | undefined {
    const { minElevationM, maxElevationM } = statistics ?? {};
    return minElevationM === undefined || maxElevationM === undefined ? undefined : elevationM >= (minElevationM + maxElevationM) / 2;
}

const isImplausibleZero = ({ depthCm, elevationM }: SnowMeasurement, others: readonly SnowMeasurement[]): boolean =>
    depthCm < 1 && others.some((other) => other.depthCm >= SNOW_NEARBY_CM && other.elevationM <= elevationM + ELEVATION_MARGIN_M);
