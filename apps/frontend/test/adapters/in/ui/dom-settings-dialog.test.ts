// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { DomSettingsDialog } from '@/adapters/in/ui/dom-settings-dialog';
import { type Settings, defaultSettings } from '@/domain/settings/settings';

describe('DomSettingsDialog (FR-SET-001)', () => {
    let changes: Partial<Settings>[];

    beforeEach(() => {
        document.body.replaceChildren();
        changes = [];
        const changeSettings = { execute: async (change: Partial<Settings>): Promise<void> => void changes.push(change) };
        new DomSettingsDialog(document, changeSettings, { ...defaultSettings(), units: 'imperial' }, 1).open();
    });

    const checked = (): string[] => [...document.querySelectorAll<HTMLInputElement>('#settings input:checked')].map((radio) => radio.value);

    it('opens with the current settings chosen', () => {
        expect(document.querySelector<HTMLDialogElement>('#settings')!.open).toBe(true);
        expect([...document.querySelectorAll('#settings legend')].map((legend) => legend.textContent)).toEqual([
            'Appearance',
            'Units',
            'Terrain height',
            'Graphics quality',
            'Animations',
            'Performance stats',
        ]);
        expect(checked()).toEqual(['system', 'imperial', '1', 'auto', 'system', 'false']);
    });

    it('applies a choice at once, with its typed value', () => {
        document.querySelector<HTMLInputElement>('input[name="setting-verticalExaggeration"][value="1.5"]')!.click();
        document.querySelector<HTMLInputElement>('input[name="setting-quality"][value="low"]')!.click();
        document.querySelector<HTMLInputElement>('input[name="setting-showStats"][value="true"]')!.click();

        expect(changes).toEqual([{ verticalExaggeration: 1.5 }, { quality: 'low' }, { showStats: true }]);
        expect(checked()).toEqual(['system', 'imperial', '1.5', 'low', 'system', 'true']);
    });
});
