import type { BBoxDto } from './terrain';
import type { SnowDepthsDto, SnowReliabilityDto } from './weather';

export type SkiAreaActivityDto = 'downhill' | 'nordic';

/** How a ski area colours its runs by difficulty (OpenSkiData `runConvention`). */
export type RunConventionDto = 'europe' | 'north_america' | 'japan';

/** Key figures from OpenSkiData (FR-SEARCH-013); each only when known. */
export interface SkiAreaStatisticsDto {
    /** Downhill run length in km by difficulty (`novice` … `extreme`, `other` without difficulty). */
    runLengthKm: Record<string, number>;
    minElevationM?: number;
    maxElevationM?: number;
}

/** A further country or region of a ski area across a border. */
export interface SkiAreaPlaceDto {
    countryCode: string;
    country: string;
    region?: string;
}

/** Element of `GET /api/v1/ski-areas` and response of `GET /api/v1/ski-areas/{id}`. */
export interface SkiAreaSummaryDto {
    /** Stable ID, e.g. `osm-relation-6940815`. */
    id: string;
    name: string;
    countryCode: string;
    country: string;
    region?: string;
    locality?: string;
    /** Places besides the one above; missing if there is none. */
    otherPlaces?: SkiAreaPlaceDto[];
    activities: SkiAreaActivityDto[];
    /** Missing if unknown; then the European one applies. */
    runConvention?: RunConventionDto;
    /** Render region (extent of lifts and runs plus margin, clipped to the region limits). */
    bbox: BBoxDto;
    /** True if the region limits cut lifts or downhill runs off `bbox`, or anything of an area without any. */
    isExcerpt: boolean;
    /** Number of operating lifts. */
    liftCount: number;
    statistics?: SkiAreaStatisticsDto;
    /** Missing without enough measurements nearby. */
    snowReliability?: SnowReliabilityDto;
    /** An http(s) URL. */
    website?: string;
}

/**
 * Element of `GET /api/v1/ski-areas/list`: what the list and the map of ski areas show, filter and sort by (FR-SEARCH-015,
 * FR-SEARCH-017).
 */
export interface SkiAreaListItemDto extends Pick<
    SkiAreaSummaryDto,
    | 'id'
    | 'name'
    | 'countryCode'
    | 'country'
    | 'region'
    | 'locality'
    | 'otherPlaces'
    | 'runConvention'
    | 'liftCount'
    | 'statistics'
    | 'snowReliability'
    | 'website'
> {
    /** Position on the map (centre of the lifts): `[lon, lat]` in WGS84 degrees. */
    location: [lon: number, lat: number];
    /** Current snow depth, measured nearby; missing without a suitable station. */
    snowDepth?: SnowDepthsDto;
}

/** Response of `GET /api/v1/ski-areas/list`. */
export interface SkiAreaListDto {
    items: SkiAreaListItemDto[];
    catalogVersion: string;
}

/** Response of `GET /api/v1/ski-areas?q=`. */
export interface SkiAreaSearchResultDto {
    items: SkiAreaSummaryDto[];
    catalogVersion: string;
}
