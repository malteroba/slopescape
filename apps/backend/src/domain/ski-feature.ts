import type { GeoPoint } from './bounding-box';

/** Coordinates are stored as integers in units of 1e-6° (≈ 0.1 m) – far below the DEM resolution. */
export const MICRO_DEGREES_PER_DEGREE = 1_000_000;

/**
 * A line as flat `[lon0, lat0, lon1, lat1, …]` in micro-degrees. Compact on purpose: an import holds the
 * lifts and runs of thousands of ski areas in memory.
 */
export type Polyline = Int32Array;

/** Facts about a lift from OpenSkiData (FR-FEAT-008); each only when mapped. */
export interface LiftDetails {
    /** Persons per hour. */
    readonly capacity?: number;
    /** Persons per chair or cabin. */
    readonly occupancy?: number;
    /** Ride time in seconds. */
    readonly durationS?: number;
    readonly heating?: boolean;
    readonly bubble?: boolean;
    readonly detachable?: boolean;
}

/** Facts about a run from OpenSkiData (FR-FEAT-008); each only when mapped. */
export interface RunDetails {
    /** OSM `piste:grooming`, e.g. `classic`, `mogul`, `backcountry`. */
    readonly grooming?: string;
    readonly lit?: boolean;
}

/**
 * A lift or run of other ski areas only (ADR-0035): `cut` if none of them is connected with the shown one and all reach
 * beyond its region, else `shown`.
 */
export type NeighbourKind = 'shown' | 'cut';

export interface SkiLift {
    readonly name?: string;
    readonly ref?: string;
    readonly liftType?: string;
    /** Runs through a tunnel, below the surface; set only when true. */
    readonly tunnel?: true;
    readonly details?: LiftDetails;
    readonly neighbour?: NeighbourKind;
    readonly lines: readonly Polyline[];
}

export interface SkiRun {
    readonly name?: string;
    readonly ref?: string;
    readonly uses: readonly string[];
    readonly difficulty?: string;
    /** Runs through a tunnel, below the surface; set only when true. */
    readonly tunnel?: true;
    readonly details?: RunDetails;
    readonly neighbour?: NeighbourKind;
    /** Mapped as an area; `lines` hold its outlines. */
    readonly isArea: boolean;
    readonly lines: readonly Polyline[];
}

/** Lifts and runs of one ski area (FR-FEAT-001/002). */
export interface SkiAreaFeatures {
    readonly lifts: readonly SkiLift[];
    readonly runs: readonly SkiRun[];
}

export const EMPTY_SKI_AREA_FEATURES: SkiAreaFeatures = { lifts: [], runs: [] };

export function toPolyline(points: readonly GeoPoint[]): Polyline {
    const line = new Int32Array(points.length * 2);
    points.forEach((p, i) => {
        line[i * 2] = Math.round(p.lon * MICRO_DEGREES_PER_DEGREE);
        line[i * 2 + 1] = Math.round(p.lat * MICRO_DEGREES_PER_DEGREE);
    });
    return line;
}

/** `[lon, lat]` pairs in degrees. */
export function polylineCoordinates(line: Polyline): [number, number][] {
    const coordinates: [number, number][] = [];
    for (let i = 0; i + 1 < line.length; i += 2) {
        coordinates.push([line[i]! / MICRO_DEGREES_PER_DEGREE, line[i + 1]! / MICRO_DEGREES_PER_DEGREE]);
    }
    return coordinates;
}
