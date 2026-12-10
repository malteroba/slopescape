import type { BBoxDto } from './terrain';

export type SkiAreaActivityDto = 'downhill' | 'nordic';

/** Element of `GET /api/v1/ski-areas` and response of `GET /api/v1/ski-areas/{id}`. */
export interface SkiAreaSummaryDto {
    /** Stable ID, e.g. `osm-relation-6940815`. */
    id: string;
    name: string;
    countryCode: string;
    country: string;
    region?: string;
    locality?: string;
    activities: SkiAreaActivityDto[];
    /** Render region (extent of lifts and runs plus margin, clipped to the region limits). */
    bbox: BBoxDto;
    /** True if `bbox` was clipped to the region limits. */
    isExcerpt: boolean;
}

/** Response of `GET /api/v1/ski-areas?q=`. */
export interface SkiAreaSearchResultDto {
    items: SkiAreaSummaryDto[];
    catalogVersion: string;
}
