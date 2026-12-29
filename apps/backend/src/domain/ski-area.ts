import type { BoundingBox, GeoPoint } from './bounding-box';

export const SKI_AREA_ACTIVITIES = ['downhill', 'nordic'] as const;
export type SkiAreaActivity = (typeof SKI_AREA_ACTIVITIES)[number];

export const isSkiAreaActivity = (value: string): value is SkiAreaActivity => (SKI_AREA_ACTIVITIES as readonly string[]).includes(value);

/** How a ski area colours its runs by difficulty (FR-FEAT-003). */
export const RUN_CONVENTIONS = ['europe', 'north_america', 'japan'] as const;
export type RunConvention = (typeof RUN_CONVENTIONS)[number];

export const isRunConvention = (value: unknown): value is RunConvention => (RUN_CONVENTIONS as readonly unknown[]).includes(value);

/** Key figures of a ski area from OpenSkiData's statistics (FR-SEARCH-013); each only when known. */
export interface SkiAreaStatistics {
    /** Length of the downhill runs in km by difficulty (`piste:difficulty`; `other` for runs without one). */
    readonly runLengthKm: Readonly<Record<string, number>>;
    readonly minElevationM?: number;
    readonly maxElevationM?: number;
}

/** A further country or region of a ski area. */
export interface SkiAreaPlace {
    /** ISO 3166-1 alpha-2. */
    readonly countryCode: string;
    readonly countryName: string;
    readonly regionName?: string;
}

/** A searchable ski area of the catalog (see specs/03-domain-model.md). */
export interface SkiArea {
    /** Stable ID derived from upstream sources, e.g. `osm-relation-6940815`. */
    readonly id: string;
    readonly name: string;
    /** ISO 3166-1 alpha-2. */
    readonly countryCode: string;
    readonly countryName: string;
    readonly regionName?: string;
    readonly locality?: string;
    /** For a ski area across a border: its places besides the one above. */
    readonly otherPlaces?: readonly SkiAreaPlace[];
    readonly activities: readonly SkiAreaActivity[];
    /** Only when known. */
    readonly runConvention?: RunConvention;
    /** Render region, see `deriveRegionBox`. */
    readonly region: BoundingBox;
    /** True if the region limits cut lifts or downhill runs off `region`, or anything of an area without any. */
    readonly isExcerpt: boolean;
    /** Centroid of the lift coordinates (fallback: centre of the extent). */
    readonly anchor: GeoPoint;
    /** Number of operating lifts (ranking and display); a railway mapped in several pieces counts once. */
    readonly liftCount: number;
    readonly statistics?: SkiAreaStatistics;
    /** The height above which 70 % of the length of its downhill runs lie (ADR-0054); only when known. */
    readonly runElevationM?: number;
    /** An http(s) URL. */
    readonly website?: string;
}
