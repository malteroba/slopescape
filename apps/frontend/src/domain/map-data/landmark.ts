import type { GeoPoint } from '@/domain/shared/geo';

/** A summit or pass from OSM (FR-FEAT-015); `name` and `elevationM` only if mapped. */
export interface Peak {
    id: string;
    kind: 'peak' | 'saddle';
    position: GeoPoint;
    name?: string;
    elevationM?: number;
}

/** OSM `place` values, largest first. */
export const PLACE_KINDS = ['city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'locality'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** A named place from OSM (FR-FEAT-016). */
export interface Place {
    id: string;
    kind: PlaceKind;
    name: string;
    position: GeoPoint;
}

/** Peaks and places of a region: what labels name. */
export interface Landmarks {
    peaks: Peak[];
    places: Place[];
    attribution: string;
}
