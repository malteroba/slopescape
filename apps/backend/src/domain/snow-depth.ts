import type { BoundingBox, GeoPoint } from './bounding-box';
import { boxAround, distanceKm } from './geo-distance';
import type { SkiArea } from './ski-area';

/** Who measures, to be named and linked next to the values. */
export interface WeatherProvider {
    readonly name: string;
    readonly url: string;
}

/** The latest snow depth of a measuring station. */
export interface SnowMeasurement {
    readonly station: string;
    readonly location: GeoPoint;
    readonly elevationM: number;
    readonly depthCm: number;
    readonly measuredAt: Date;
    readonly provider: WeatherProvider;
}

export interface NearbySnowMeasurement extends SnowMeasurement {
    /** From the centre of the lifts. */
    readonly distanceKm: number;
}

/** How far a station outside the ski area may be from the centre of its lifts. */
const MAX_DISTANCE_KM = 10;
/** How far a station may be below the lowest or above the highest point of the ski area. */
const ELEVATION_MARGIN_M = 100;
/** Older values say too little about today, e.g. of a broken station. Some networks publish the values of a morning only on the next day. */
const MAX_AGE_MS = 54 * 60 * 60 * 1000;
/** A second station is only worth showing at another elevation. */
const MIN_ELEVATION_DIFFERENCE_M = 150;
const MAX_PLAUSIBLE_DEPTH_CM = 1000;
/** A sensor without signal reports 0: not believed while a station that is not much higher has at least this much snow. */
const SNOW_NEARBY_CM = 20;

type MeasuredArea = Pick<SkiArea, 'anchor' | 'region' | 'statistics'>;

/** Where stations for a ski area are looked for: around its lifts and in the whole ski area. */
export const snowStationBox = ({ anchor, region }: MeasuredArea): BoundingBox => boxAround(anchor, MAX_DISTANCE_KM).union(region);

/**
 * The measurements to show for a ski area (FR-WEATHER-002), the highest first: of the nearest suitable station and of the
 * nearest one at a clearly different elevation, if there is one.
 */
export function selectSnowMeasurements(area: MeasuredArea, candidates: readonly SnowMeasurement[], now: Date): NearbySnowMeasurement[] {
    const current = candidates.filter(
        ({ depthCm, measuredAt }) =>
            depthCm >= 0 && depthCm <= MAX_PLAUSIBLE_DEPTH_CM && Math.abs(now.getTime() - measuredAt.getTime()) <= MAX_AGE_MS
    );
    const suitable = current
        .filter((measurement) => !isImplausibleZero(measurement, current) && hasElevationOf(area, measurement.elevationM))
        .map((measurement) => ({ ...measurement, distanceKm: distanceKm(area.anchor, measurement.location) }))
        .filter((measurement) => measurement.distanceKm <= MAX_DISTANCE_KM || area.region.contains(measurement.location))
        .sort((a, b) => a.distanceKm - b.distanceKm);
    const nearest = suitable[0];
    if (!nearest) return [];
    const other = suitable.find(({ elevationM }) => Math.abs(elevationM - nearest.elevationM) >= MIN_ELEVATION_DIFFERENCE_M);
    return (other ? [nearest, other] : [nearest]).sort((a, b) => b.elevationM - a.elevationM);
}

function hasElevationOf({ statistics }: MeasuredArea, elevationM: number): boolean {
    const { minElevationM = -Infinity, maxElevationM = Infinity } = statistics ?? {};
    return elevationM >= minElevationM - ELEVATION_MARGIN_M && elevationM <= maxElevationM + ELEVATION_MARGIN_M;
}

const isImplausibleZero = ({ depthCm, elevationM }: SnowMeasurement, others: readonly SnowMeasurement[]): boolean =>
    depthCm < 1 && others.some((other) => other.depthCm >= SNOW_NEARBY_CM && other.elevationM <= elevationM + ELEVATION_MARGIN_M);
