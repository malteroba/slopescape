// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { DomTextureModeSelector } from '@/adapters/in/ui/dom-texture-mode-selector';
import type { TextureMode } from '@/domain/texture-mode';

describe('DomTextureModeSelector', () => {
    let root: HTMLElement;
    let modes: TextureMode[];

    beforeEach(() => {
        document.body.replaceChildren();
        root = document.createElement('div');
        document.body.append(root);
        modes = [];
        new DomTextureModeSelector(root, { execute: async (mode) => void modes.push(mode) }, 'osm').start();
    });

    const toggle = (): HTMLButtonElement => root.querySelector<HTMLButtonElement>('.layer-toggle')!;
    const panel = (): HTMLElement => root.querySelector<HTMLElement>('.layer-panel')!;
    const tiles = (): HTMLButtonElement[] => Array.from(root.querySelectorAll<HTMLButtonElement>('[role="radio"]'));

    it('shows the current mode on a closed layer button', () => {
        expect(toggle().getAttribute('aria-expanded')).toBe('false');
        expect(toggle().dataset['mode']).toBe('osm');
        expect(panel().hidden).toBe(true);
    });

    it('lists the selectable modes as tiles, none checked for a mode set only by URL', () => {
        toggle().click();

        expect(toggle().getAttribute('aria-expanded')).toBe('true');
        expect(panel().hidden).toBe(false);
        expect(tiles().map((tile) => tile.dataset['mode'])).toEqual(['landcover', 'aerial', 'topo', 'slope']);
        expect(tiles().map((tile) => tile.textContent)).toEqual(['Terrain', 'Aerial', 'OpenTopoMap', 'Slope angle']);
        expect(tiles().map((tile) => tile.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false']);
    });

    it('forwards a chosen mode and keeps the panel open for comparing', () => {
        toggle().click();
        tiles()[3]!.click();

        expect(modes).toEqual(['slope']);
        expect(tiles().map((tile) => tile.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'true']);
        expect(toggle().dataset['mode']).toBe('slope');
        expect(panel().hidden).toBe(false);
    });

    it('does not forward the current mode again', () => {
        toggle().click();
        tiles()[3]!.click();
        tiles()[3]!.click();

        expect(modes).toEqual(['slope']);
    });

    it('closes with Escape, the button and a click elsewhere', () => {
        toggle().click();
        panel().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(panel().hidden).toBe(true);

        toggle().click();
        toggle().click();
        expect(panel().hidden).toBe(true);

        toggle().click();
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(panel().hidden).toBe(true);
    });

    it('adds further sections below the tiles', () => {
        const section = document.createElement('fieldset');
        const selector = new DomTextureModeSelector(root, { execute: async () => undefined }, 'landcover');
        selector.start();

        selector.addSection(section);

        expect(panel().lastElementChild).toBe(section);
    });
});
