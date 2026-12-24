import type { SettingsStore } from '@/application/ports/settings-store';
import { APPEARANCES, GRAPHICS_QUALITIES, MOTION_PREFERENCES, type Settings, exaggerationOptions } from '@/domain/settings/settings';
import { UNIT_SYSTEMS } from '@/domain/shared/units';

/** `localStorage` key of the settings. */
export const SETTINGS_KEY = 'slopescape.settings';

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Keeps the settings in the browser storage (FR-SET-001), only those that differ from the defaults: the others follow
 * later changes of the defaults (e.g. of the rendering style), and with the defaults nothing is stored. Missing,
 * blocked or corrupted storage means the defaults.
 */
export class LocalStorageSettingsStore implements SettingsStore {
    constructor(
        private readonly storage: SettingsStorage | undefined,
        private readonly defaults: Settings
    ) {}

    load(): Settings {
        const saved = this.read();
        const { defaults } = this;
        return {
            appearance: oneOf(APPEARANCES, saved.appearance) ?? defaults.appearance,
            quality: oneOf(GRAPHICS_QUALITIES, saved.quality) ?? defaults.quality,
            motion: oneOf(MOTION_PREFERENCES, saved.motion) ?? defaults.motion,
            units: oneOf(UNIT_SYSTEMS, saved.units) ?? defaults.units,
            verticalExaggeration:
                oneOf(exaggerationOptions(defaults.verticalExaggeration), saved.verticalExaggeration) ?? defaults.verticalExaggeration,
            showStats: oneOf([true, false], saved.showStats) ?? defaults.showStats,
        };
    }

    save(settings: Settings): void {
        const changed = Object.entries(settings).filter(([key, value]) => value !== this.defaults[key as keyof Settings]);
        try {
            if (changed.length === 0) this.storage?.removeItem(SETTINGS_KEY);
            else this.storage?.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(changed)));
        } catch {
            // quota exceeded or storage blocked: the settings last until the page is left
        }
    }

    private read(): Record<string, unknown> {
        try {
            const value: unknown = JSON.parse(this.storage?.getItem(SETTINGS_KEY) ?? '{}');
            return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
        } catch {
            return {};
        }
    }
}

const oneOf = <T>(options: readonly T[], value: unknown): T | undefined => options.find((option) => option === value);
