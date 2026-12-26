// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { DomTextureModeSelector } from '@/adapters/in/ui/dom-texture-mode-selector';
import type { TextureMode } from '@/domain/settings/texture-mode';

describe('DomTextureModeSelector', () => {
    let root: HTMLElement;
    let modes: TextureMode[];

    beforeEach(() => {
        document.body.replaceChildren();
        root = document.createElement('div');
        document.body.append(root);
        modes = [];
        new DomTextureModeSelector(root, { execute: async (mode) => void modes.push(mode) }, 'elevation').start();
    });

    const toggle = (): HTMLButtonElement => root.querySelector<HTMLButtonElement>('.layer-toggle')!;
    const panel = (): HTMLElement => document.querySelector<HTMLElement>('.layer-panel')!;
    const tiles = (): HTMLButtonElement[] => Array.from(panel().querySelectorAll<HTMLButtonElement>('[role="radio"]'));

    it('shows the current mode on a closed layer button', () => {
        expect(toggle().getAttribute('aria-expanded')).toBe('false');
        expect(toggle().dataset['mode']).toBe('elevation');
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

    it('closes when a button elsewhere, like the one of the menu, is pressed with the keyboard (FR-MENU-001)', () => {
        const other = document.createElement('button');
        document.body.append(other);
        toggle().click();

        // Enter and Space send a click without a pointer event
        other.click();

        expect(panel().hidden).toBe(true);
    });

    it('puts the panel outside its root, so it can lie above the sheet of the cards', () => {
        expect(panel().parentElement).toBe(document.body);
    });

    it('stays open for a press inside the panel', () => {
        toggle().click();
        panel().dispatchEvent(new Event('pointerdown', { bubbles: true }));

        expect(panel().hidden).toBe(false);
    });

    it('adds further sections below the tiles', () => {
        document.body.replaceChildren(root);
        const section = document.createElement('fieldset');
        const selector = new DomTextureModeSelector(root, { execute: async () => undefined }, 'landcover');
        selector.start();

        selector.addSection(section);

        expect(panel().querySelector('.layer-content')!.lastElementChild).toBe(section);
    });

    describe('as a sheet on phones', () => {
        const header = (): HTMLElement => panel().querySelector<HTMLElement>('.layer-header')!;

        function pointer(target: Element, type: string, clientY: number, timeStamp: number): void {
            const event = new PointerEvent(type, { bubbles: true, pointerId: 1, clientY });
            Object.defineProperty(event, 'timeStamp', { value: timeStamp });
            target.dispatchEvent(event);
        }

        beforeEach(() => {
            toggle().click();
            Object.defineProperty(panel(), 'offsetHeight', { value: 500 });
        });

        it('closes with × and returns the focus to the button', () => {
            header().querySelector('button')!.click();

            expect(panel().hidden).toBe(true);
            expect(document.activeElement).toBe(toggle());
        });

        it('follows the finger and closes when pulled far enough', () => {
            pointer(header(), 'pointerdown', 100, 0);
            pointer(header(), 'pointermove', 300, 2000);
            expect(panel().style.transform).toBe('translateY(200px)');
            pointer(header(), 'pointerup', 300, 2000);

            expect(panel().hidden).toBe(true);
            expect(panel().style.transform).toBe('');
        });

        it('closes with a short flick down', () => {
            pointer(header(), 'pointerdown', 100, 0);
            pointer(header(), 'pointermove', 160, 50);
            pointer(header(), 'pointerup', 160, 50);

            expect(panel().hidden).toBe(true);
        });

        it.each([
            ['a short slow pull', 'pointerup', 150],
            ['a pull upwards', 'pointerup', 20],
            ['a cancelled pull', 'pointercancel', 400],
        ])('stays open after %s', (_, end, toY) => {
            pointer(header(), 'pointerdown', 100, 0);
            pointer(header(), 'pointermove', toY, 2000);
            pointer(header(), end, toY, 2000);

            expect(panel().hidden).toBe(false);
            expect(panel().style.transform).toBe('');
        });
    });
});
