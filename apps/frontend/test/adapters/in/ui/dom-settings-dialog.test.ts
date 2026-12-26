// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { DomSettingsDialog } from '@/adapters/in/ui/dom-settings-dialog';
import { type Settings, defaultSettings } from '@/domain/settings/settings';

describe('DomSettingsDialog (FR-SET-001)', () => {
    let changes: Partial<Settings>[];
    let dialog: DomSettingsDialog;

    beforeEach(() => {
        document.body.replaceChildren();
        changes = [];
        const changeSettings = { execute: async (change: Partial<Settings>): Promise<void> => void changes.push(change) };
        dialog = new DomSettingsDialog(document, changeSettings, { ...defaultSettings(), units: 'imperial' }, 1);
        dialog.open();
    });

    const checked = (): string[] => [...document.querySelectorAll<HTMLInputElement>('#settings input:checked')].map((radio) => radio.value);
    const headers = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('button.settings-header')];
    const texts = (selector: string): (string | null)[] =>
        headers().map((header) => header.querySelector<HTMLElement>(selector)!.textContent);
    const expanded = (): (string | null)[] =>
        headers()
            .filter((header) => header.getAttribute('aria-expanded') === 'true')
            .map((header) => header.querySelector('.settings-title')!.textContent);

    it('opens with the current settings chosen and named in the groups, the first one open', () => {
        expect(document.querySelector<HTMLDialogElement>('#settings')!.open).toBe(true);
        expect(texts('.settings-title')).toEqual(['Appearance', 'Units', 'Animations', 'Terrain height', 'Graphics quality']);
        expect(texts('.settings-note')).toEqual(['System', 'Imperial', 'System', '1×', 'Automatic']);
        expect(checked()).toEqual(['system', 'imperial', 'system', '1', 'auto']);
        expect(expanded()).toEqual(['Appearance']);
    });

    it('opens with the first group again, whichever was open before', () => {
        headers()[2]!.click();
        document.querySelector<HTMLButtonElement>('#settings .dialog-close')!.click();
        dialog.open();

        expect(expanded()).toEqual(['Appearance']);
    });

    it('keeps at most one group open', () => {
        const units = headers()[1];

        units!.click();
        expect(expanded()).toEqual(['Units']);
        units!.click();
        expect(expanded()).toEqual([]);
    });

    it('applies a choice at once, with its typed value, and keeps its group open', () => {
        headers()[3]!.click();
        document.querySelector<HTMLInputElement>('input[name="setting-verticalExaggeration"][value="1.5"]')!.click();
        document.querySelector<HTMLInputElement>('input[name="setting-quality"][value="low"]')!.click();

        expect(changes).toEqual([{ verticalExaggeration: 1.5 }, { quality: 'low' }]);
        expect(checked()).toEqual(['system', 'imperial', 'system', '1.5', 'low']);
        expect(texts('.settings-note')).toEqual(['System', 'Imperial', 'System', '1.5×', 'Low']);
        expect(expanded()).toEqual(['Terrain height']);
    });

    it('switches a setting that is only on or off right in the list, without closing the open group', () => {
        const box = document.querySelector<HTMLInputElement>('input[name="setting-showStats"]')!;
        expect(box.checked).toBe(false);

        box.click();
        box.click();

        expect(changes).toEqual([{ showStats: true }, { showStats: false }]);
        expect(expanded()).toEqual(['Appearance']);
    });

    it('says how much higher the terrain gets, also for the exaggeration of the rendering style', () => {
        document.body.replaceChildren();
        new DomSettingsDialog(document, { execute: async () => undefined }, defaultSettings(1.3), 1.3);

        const notes = [...document.querySelectorAll('#setting-verticalExaggeration .settings-note')].map((note) => note.textContent);
        expect(notes).toEqual(['True proportions', '25% higher', '30% higher', '50% higher', 'Twice as high']);
    });
});
