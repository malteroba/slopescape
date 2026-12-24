import { describe, expect, it } from 'vitest';
import { LocalStorageSettingsStore, SETTINGS_KEY, type SettingsStorage } from '@/adapters/out/storage/local-storage-settings-store';
import { type Settings, defaultSettings } from '@/domain/settings/settings';

const defaults = defaultSettings(1.3);

function memoryStorage(raw?: string): SettingsStorage & { items: Map<string, string> } {
    const items = new Map<string, string>(raw === undefined ? [] : [[SETTINGS_KEY, raw]]);
    return {
        items,
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
        removeItem: (key) => void items.delete(key),
    };
}

describe('LocalStorageSettingsStore (FR-SET-001)', () => {
    it('restores the saved settings', () => {
        const storage = memoryStorage();
        const settings: Settings = {
            appearance: 'dark',
            quality: 'low',
            motion: 'reduced',
            units: 'imperial',
            verticalExaggeration: 1.5,
            showStats: true,
        };

        new LocalStorageSettingsStore(storage, defaults).save(settings);

        expect(new LocalStorageSettingsStore(storage, defaults).load()).toEqual(settings);
    });

    it('stores only what differs from the defaults, so the rest follows them', () => {
        const storage = memoryStorage();
        const store = new LocalStorageSettingsStore(storage, defaults);

        store.save({ ...defaults, units: 'imperial' });
        expect(storage.items.get(SETTINGS_KEY)).toBe('{"units":"imperial"}');
        expect(new LocalStorageSettingsStore(storage, defaultSettings(2)).load().verticalExaggeration).toBe(2);

        store.save(defaults);
        expect(storage.items.has(SETTINGS_KEY)).toBe(false);
    });

    it.each([
        undefined,
        'not json',
        'null',
        '[]',
        '{"appearance":"pink","quality":"ultra","motion":1,"units":null,"verticalExaggeration":-3,"showStats":"yes"}',
    ])('falls back to the defaults for %s', (raw) => {
        expect(new LocalStorageSettingsStore(memoryStorage(raw), defaults).load()).toEqual(defaults);
    });

    it('keeps the valid settings beside an invalid one', () => {
        const storage = memoryStorage('{"quality":"ultra","units":"imperial"}');

        expect(new LocalStorageSettingsStore(storage, defaults).load()).toEqual({ ...defaults, units: 'imperial' });
    });

    it('works without storage', () => {
        const store = new LocalStorageSettingsStore(undefined, defaults);

        expect(() => store.save({ ...defaults, quality: 'high' })).not.toThrow();
        expect(store.load()).toEqual(defaults);
    });
});
