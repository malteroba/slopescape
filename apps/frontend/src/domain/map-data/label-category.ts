import type { Landmarks } from './landmark';

/**
 * Kinds of flags and pins that can be shown or hidden one by one; restaurants, ski services (shops, rentals, schools),
 * medical places (doctors, pharmacies, defibrillators, first aid, mountain rescue), lift stations, public transport (bus
 * stops, train stations) and parking are pins (FR-FEAT-008).
 */
export const LABEL_CATEGORIES = [
    'peaks',
    'places',
    'restaurants',
    'ski-services',
    'medical',
    'lift-stations',
    'public-transport',
    'parking',
] as const;
export type LabelCategory = (typeof LABEL_CATEGORIES)[number];

/** Hidden until the user chooses them: they would crowd the ski area. */
const HIDDEN_BY_DEFAULT: ReadonlySet<LabelCategory> = new Set(['ski-services', 'medical', 'public-transport', 'parking']);

/** Shown until the user chooses: all but ski services, medical places, public transport and parking. */
export const DEFAULT_LABEL_CATEGORIES: readonly LabelCategory[] = LABEL_CATEGORIES.filter((category) => !HIDDEN_BY_DEFAULT.has(category));

/** The landmarks of the shown categories only. */
export function withLabelCategories(landmarks: Landmarks, shown: ReadonlySet<LabelCategory>): Landmarks {
    return {
        ...landmarks,
        peaks: shown.has('peaks') ? landmarks.peaks : [],
        places: shown.has('places') ? landmarks.places : [],
    };
}
