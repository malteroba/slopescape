/** Attributions of the data sources shown, by where they appear (FR-ATTR-001). */
export interface Attributions {
    /** Sources whose terms ask for the credit on the map itself. */
    readonly onMap: readonly string[];
    /** The others, listed in the About dialog. */
    readonly about: readonly string[];
}

export const NO_ATTRIBUTIONS: Attributions = { onMap: [], about: [] };

/** All parts together, without duplicates. */
export const mergeAttributions = (parts: readonly Attributions[]): Attributions => ({
    onMap: [...new Set(parts.flatMap((part) => part.onMap))],
    about: [...new Set(parts.flatMap((part) => part.about))],
});
