import type { Settings } from '@/domain/settings/settings';

/** Keeps the settings of this device across reloads (FR-SET-001). */
export interface SettingsStore {
    /** The kept settings, the defaults for whatever is missing or no longer valid. */
    load(): Settings;
    save(settings: Settings): void;
}
