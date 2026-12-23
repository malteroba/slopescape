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

/** A country with a region in it, as far as known. */
export interface SkiAreaPlace {
    /** ISO 3166-1 alpha-2. */
    countryCode: string;
    country: string;
    region?: string;
}

export interface SkiArea {
    id: string;
    name: string;
    countryCode: string;
    country: string;
    region?: string;
    locality?: string;
    /** For a ski area across a border: its places besides the one above. */
    otherPlaces?: readonly SkiAreaPlace[];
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

/** All countries and regions of a ski area, the main one first. */
export const skiAreaPlaces = ({
    countryCode,
    country,
    region,
    otherPlaces,
}: Pick<SkiArea, 'countryCode' | 'country' | 'region' | 'otherPlaces'>): SkiAreaPlace[] => [
    { countryCode, country, ...(region !== undefined && { region }) },
    ...(otherPlaces ?? []),
];

/** Disambiguating location, e.g. `Vorarlberg, Austria`; across a border `Valais, Switzerland / Valle D'Aosta, Italy`. */
export function skiAreaLocation(area: Pick<SkiArea, 'countryCode' | 'country' | 'region' | 'locality' | 'otherPlaces'>): string {
    const regions = new Map<string, string[]>();
    for (const { country, region } of skiAreaPlaces(area)) {
        regions.set(country, [...(regions.get(country) ?? []), ...(region ? [region] : [])]);
    }
    if (area.region === undefined && area.locality) regions.get(area.country)!.unshift(area.locality);
    return [...regions].map(([country, names]) => [...names, country].join(', ')).join(' / ');
}

/** Display label, e.g. `Damüls (Vorarlberg, Austria)`. */
export const skiAreaLabel = (area: SkiArea): string => `${area.name} (${skiAreaLocation(area)})`;
