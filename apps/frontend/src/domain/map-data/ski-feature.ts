import type { GeoPoint } from '@/domain/shared/geo';

export type SkiLine = readonly GeoPoint[];

/**
 * How a missing difficulty was estimated: from an overlapping area or centre line, other pieces
 * of the run, the runs it links, or the gradient.
 */
export type DifficultyEstimate = 'area' | 'run' | 'neighbours' | 'gradient';

export interface SkiLift {
    kind: 'lift';
    name?: string;
    ref?: string;
    /** OSM `aerialway`/`railway` value, e.g. `chair_lift`, `gondola`, `t-bar`, `funicular`. */
    liftType?: string;
    /** The lift passes through a tunnel, at least in part; only set when true. */
    tunnel?: true;
    /** Persons per hour. */
    capacity?: number;
    /** Persons per chair or cabin. */
    occupancy?: number;
    /** Ride time in seconds. */
    durationS?: number;
    heating?: boolean;
    bubble?: boolean;
    detachable?: boolean;
    /** Belongs to other ski areas only, so it does not count for the shown one; only set when true. */
    neighbour?: true;
    lines: SkiLine[];
}

export interface SkiRun {
    kind: 'run';
    name?: string;
    ref?: string;
    /** OSM `piste:type` values, e.g. `downhill`, `nordic`. */
    uses: string[];
    /** OSM `piste:difficulty`, e.g. `easy`, `intermediate`; estimated where `difficultyEstimate` is set. */
    difficulty?: string;
    /** Set when OSM has no difficulty and `difficulty` was estimated, by what (see `withEstimatedDifficulties`). */
    difficultyEstimate?: DifficultyEstimate;
    /** The run passes through a tunnel, below the surface; only set when true. */
    tunnel?: true;
    /** OSM `piste:grooming`, e.g. `classic`, `mogul`, `backcountry`. */
    grooming?: string;
    lit?: boolean;
    /** Belongs to other ski areas only, so it does not count for the shown one; only set when true. */
    neighbour?: true;
    /** The run is mapped as an area; `lines` are its outline. */
    isArea: boolean;
    lines: SkiLine[];
}

export type SkiFeature = SkiLift | SkiRun;

export interface SkiAreaFeatures {
    features: SkiFeature[];
    attribution: string;
}

/** Lifts hanging on a cable above the ground; all others run on it. */
const AERIAL_LIFT_TYPES = new Set(['cable_car', 'gondola', 'mixed_lift', 'chair_lift', 'zip_line']);

export const isAerialLift = (lift: SkiLift): boolean => lift.liftType !== undefined && AERIAL_LIFT_TYPES.has(lift.liftType);

/**
 * Lifts whose pylons never stand far apart. Gondolas and cable cars have long spans in reality (35 % and 78 % of those
 * mapped with pylons have one over 300 m).
 */
export const hasShortSpans = (lift: SkiLift): boolean => lift.liftType === 'chair_lift' || lift.liftType === 'mixed_lift';

/**
 * Lifts on the ground that run below the surface (e.g. the funicular Gletscherexpress in the Pitztal). Aerial lifts
 * keep their cables: their tunnels are taken as short sections, e.g. at a station.
 */
export const isUndergroundLift = (lift: SkiLift): boolean => lift.tunnel === true && !isAerialLift(lift);

/** How a ski area colours its runs by difficulty (FR-FEAT-003). */
export type RunConvention = 'europe' | 'north_america' | 'japan';
