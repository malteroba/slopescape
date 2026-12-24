import type { Appearance } from '@/domain/settings/settings';

/** Switches the user interface between light and dark (FR-SET-006). */
export interface AppearanceView {
    setAppearance(appearance: Appearance): void;
}
