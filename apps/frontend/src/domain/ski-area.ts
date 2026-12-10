import type { BBox } from '@/domain/geo';

export type SkiAreaActivity = 'downhill' | 'nordic';

export interface SkiArea {
    id: string;
    name: string;
    countryCode: string;
    country: string;
    region?: string;
    locality?: string;
    activities: SkiAreaActivity[];
    /** Render region of the ski area. */
    bbox: BBox;
    /** True if `bbox` is only an excerpt of a larger ski area. */
    isExcerpt: boolean;
}

/** Minimum query length of the ski-area search (FR-SEARCH-001). */
export const MIN_SEARCH_LENGTH = 2;

/** Disambiguating location, e.g. `Vorarlberg, Austria`. */
export const skiAreaLocation = (area: SkiArea): string => [area.region ?? area.locality, area.country].filter(Boolean).join(', ');

/** Display label, e.g. `Damüls (Vorarlberg, Austria)`. */
export const skiAreaLabel = (area: SkiArea): string => `${area.name} (${skiAreaLocation(area)})`;
