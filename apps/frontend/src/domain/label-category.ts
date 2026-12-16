import type { Landmarks } from './landmark';

/**
 * Kinds of flags and pins that can be shown or hidden one by one; restaurants, lift stations, public transport (bus stops,
 * train stations) and parking are pins (FR-FEAT-008).
 */
export const LABEL_CATEGORIES = ['peaks', 'places', 'restaurants', 'lift-stations', 'public-transport', 'parking'] as const;
export type LabelCategory = (typeof LABEL_CATEGORIES)[number];

/** Shown until the user chooses: all but public transport and parking, which would crowd the ski area. */
export const DEFAULT_LABEL_CATEGORIES: readonly LabelCategory[] = LABEL_CATEGORIES.filter(
    (category) => category !== 'public-transport' && category !== 'parking'
);

/** The landmarks of the shown categories only. */
export function withLabelCategories(landmarks: Landmarks, shown: ReadonlySet<LabelCategory>): Landmarks {
    return {
        ...landmarks,
        peaks: shown.has('peaks') ? landmarks.peaks : [],
        places: shown.has('places') ? landmarks.places : [],
    };
}
