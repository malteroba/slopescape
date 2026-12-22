import type { BBox } from '@/domain/geo';

export type SkiAreaActivity = 'downhill' | 'nordic';

/** How a ski area colours its runs by difficulty (FR-FEAT-003). */
export type RunConvention = 'europe' | 'north_america' | 'japan';

/** Key figures of a ski area (FR-SEARCH-013), from OpenSkiData or computed from its lifts and runs. */
export interface SkiAreaStatistics {
    /** Length of the downhill runs in km by difficulty (`piste:difficulty`; `other` for runs without one). */
    runLengthKm: Readonly<Record<string, number>>;
    minElevationM?: number;
    maxElevationM?: number;
}

export interface SkiArea {
    id: string;
    name: string;
    countryCode: string;
    country: string;
    region?: string;
    locality?: string;
    activities: SkiAreaActivity[];
    /** Missing if unknown; then the European one applies. */
    runConvention?: RunConvention;
    /** Render region of the ski area. */
    bbox: BBox;
    /** True if `bbox` is only an excerpt of a larger ski area. */
    isExcerpt: boolean;
    /** Number of operating lifts. */
    liftCount?: number;
    statistics?: SkiAreaStatistics;
    /** An http(s) URL. */
    website?: string;
}

/** Minimum query length of the ski-area search (FR-SEARCH-001). */
export const MIN_SEARCH_LENGTH = 2;

/** Disambiguating location, e.g. `Vorarlberg, Austria`. */
export const skiAreaLocation = (area: Pick<SkiArea, 'region' | 'locality' | 'country'>): string =>
    [area.region ?? area.locality, area.country].filter(Boolean).join(', ');

/** Display label, e.g. `Damüls (Vorarlberg, Austria)`. */
export const skiAreaLabel = (area: SkiArea): string => `${area.name} (${skiAreaLocation(area)})`;
