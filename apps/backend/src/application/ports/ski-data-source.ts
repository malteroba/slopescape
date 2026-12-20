import type { GeoPoint } from '@/domain/bounding-box';
import type { GeoExtent } from '@/domain/geo-extent';
import type { SkiAreaStatistics } from '@/domain/ski-area';
import type { SourceReference } from '@/domain/ski-area-id';
import type { TrackPoint } from '@/domain/ski-connections';
import type { LiftDetails, RunDetails } from '@/domain/ski-feature';

/** One upstream data build; `version` changes with every daily build. */
export interface SkiDataBuild {
    readonly version: string;
}

export interface UpstreamPlace {
    /** ISO 3166-1 alpha-2. */
    readonly countryCode: string;
    readonly countryName: string;
    readonly region?: string;
    readonly locality?: string;
}

export interface UpstreamViewportHint {
    readonly center: GeoPoint;
    readonly bearingDeg: number;
    readonly widthM: number;
    readonly heightM: number;
}

export interface UpstreamSkiArea {
    /** Upstream feature ID; only valid within one build (referenced by lifts and runs). */
    readonly upstreamId: string;
    readonly name?: string;
    readonly status?: string;
    readonly activities: readonly string[];
    /** E.g. `europe`, `north_america`, `japan`. */
    readonly runConvention?: string;
    readonly places: readonly UpstreamPlace[];
    readonly sources: readonly SourceReference[];
    readonly viewportHint?: UpstreamViewportHint;
    /** Extent of the upstream geometry (mostly a single point). */
    readonly geometryExtent?: GeoExtent;
    /** Upstream key figures, if any. */
    readonly statistics?: SkiAreaStatistics;
    /** An http(s) URL. */
    readonly website?: string;
}

/** A lift or run. */
export interface UpstreamSkiFeature {
    readonly status?: string;
    /** `upstreamId`s of the ski areas this feature belongs to. */
    readonly skiAreaIds: readonly string[];
    readonly name?: string;
    readonly ref?: string;
    /** Line geometry: one line per LineString, one closed line per polygon ring. */
    readonly lines: readonly (readonly TrackPoint[])[];
    /** True for polygon geometries (e.g. pistes mapped as areas); `lines` then holds their outlines. */
    readonly isArea: boolean;
}

export interface UpstreamLift extends UpstreamSkiFeature {
    /** E.g. `chair_lift`, `gondola`, `t-bar`. */
    readonly liftType?: string;
    /** The lift passes through a tunnel (OpenSkiData `tunnel`); set only when true. */
    readonly tunnel?: true;
    readonly details?: LiftDetails;
}

export interface UpstreamRun extends UpstreamSkiFeature {
    /** E.g. `downhill`, `nordic`, `sled`. */
    readonly uses: readonly string[];
    /** E.g. `easy`, `intermediate`, `advanced`. */
    readonly difficulty?: string;
    /** The run passes through a tunnel (OpenSkiData `tunnel`); set only when true. */
    readonly tunnel?: true;
    readonly details?: RunDetails;
}

/** Source of ski areas, lifts and runs (OpenSkiData, ADR-0008). Iterables stream; each is read once per import. */
export interface SkiDataSource {
    readonly attribution: string;
    latestBuild(): Promise<SkiDataBuild>;
    skiAreas(build: SkiDataBuild): AsyncIterable<UpstreamSkiArea>;
    lifts(build: SkiDataBuild): AsyncIterable<UpstreamLift>;
    runs(build: SkiDataBuild): AsyncIterable<UpstreamRun>;
}
