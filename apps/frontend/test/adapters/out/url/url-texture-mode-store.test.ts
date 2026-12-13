import { describe, expect, it } from 'vitest';
import { UrlTextureModeStore } from '@/adapters/out/url/url-texture-mode-store';
import { FakeUrlWindow } from '~/fakes/fake-url-window';

const store = (href: string): { store: UrlTextureModeStore; window: FakeUrlWindow } => {
    const window = new FakeUrlWindow(href);
    return { store: new UrlTextureModeStore(window.asWindow), window };
};

describe('UrlTextureModeStore (FR-TEX-007)', () => {
    it('reads the mode from ?texture', () => {
        expect(store('https://example.test/?skiArea=a&texture=slope').store.load()).toBe('slope');
    });

    it('ignores a missing or unknown mode', () => {
        expect(store('https://example.test/?skiArea=a').store.load()).toBeUndefined();
        expect(store('https://example.test/?texture=satellite').store.load()).toBeUndefined();
    });

    it('writes the mode and keeps the other parameters, replacing the history entry', () => {
        const { store: urlStore, window } = store('https://example.test/?skiArea=a');
        urlStore.save('aerial');

        expect(window.replaced).toEqual(['https://example.test/?skiArea=a&texture=aerial']);
    });

    it('leaves the default mode out of the URL', () => {
        const { store: urlStore, window } = store('https://example.test/?skiArea=a&texture=slope');
        urlStore.save('landcover');

        expect(window.location.href).toBe('https://example.test/?skiArea=a');
    });

    it('does not touch the history when the URL stays the same', () => {
        const { store: urlStore, window } = store('https://example.test/?texture=slope');
        urlStore.save('slope');

        expect(window.replaced).toEqual([]);
    });
});
