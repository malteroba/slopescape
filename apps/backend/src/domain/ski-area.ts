import type { BoundingBox, GeoPoint } from './bounding-box';

export const SKI_AREA_ACTIVITIES = ['downhill', 'nordic'] as const;
export type SkiAreaActivity = (typeof SKI_AREA_ACTIVITIES)[number];

export const isSkiAreaActivity = (value: string): value is SkiAreaActivity => (SKI_AREA_ACTIVITIES as readonly string[]).includes(value);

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
    readonly activities: readonly SkiAreaActivity[];
    /** Render region, see `deriveRegionBox`. */
    readonly region: BoundingBox;
    /** True if `region` was clipped to the region limits. */
    readonly isExcerpt: boolean;
    /** Centroid of the lift coordinates (fallback: centre of the extent). */
    readonly anchor: GeoPoint;
    /** Number of operating lifts (ranking and display). */
    readonly liftCount: number;
}
