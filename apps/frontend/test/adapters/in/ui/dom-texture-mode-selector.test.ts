// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomTextureModeSelector } from '@/adapters/in/ui/dom-texture-mode-selector';
import type { TextureMode } from '@/domain/texture-mode';

describe('DomTextureModeSelector', () => {
    it('lists all modes, preselects the initial one and forwards changes', () => {
        const select = document.createElement('select');
        const modes: TextureMode[] = [];
        new DomTextureModeSelector(select, { execute: async (mode) => void modes.push(mode) }, 'aerial').start();

        expect(Array.from(select.options, (option) => option.value)).toEqual(['landcover', 'aerial', 'topo', 'osm', 'slope', 'elevation']);
        expect(select.value).toBe('aerial');

        select.value = 'slope';
        select.dispatchEvent(new Event('change'));

        expect(modes).toEqual(['slope']);
    });
});
