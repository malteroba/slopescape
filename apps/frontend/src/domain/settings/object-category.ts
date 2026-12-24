/** Kinds of objects on the terrain that can be shown or hidden one by one (FR-FEAT-006); a category may have several layers. */
export const OBJECT_CATEGORIES = ['forests', 'buildings', 'water', 'roads', 'rocks', 'avalanche-barriers'] as const;
export type ObjectCategory = (typeof OBJECT_CATEGORIES)[number];

/** Shown until the user chooses: all. */
export const DEFAULT_OBJECT_CATEGORIES: readonly ObjectCategory[] = OBJECT_CATEGORIES;
