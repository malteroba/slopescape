import { describe, expect, it } from 'vitest';
import { UrlRunCategoryStore } from '@/adapters/out/url/url-run-category-store';
import type { UrlWindow } from '@/adapters/out/url/url-texture-mode-store';

class FakeWindow {
    readonly location: { href: string };
    readonly replaced: string[] = [];
    readonly history = {
        state: null,
        replaceState: (_state: unknown, _title: string, url: URL | string): void => {
            this.location.href = String(url);
            this.replaced.push(String(url));
        },
    };

    constructor(href: string) {
        this.location = { href };
    }
}

const store = (href: string): { store: UrlRunCategoryStore; window: FakeWindow } => {
    const window = new FakeWindow(href);
    return { store: new UrlRunCategoryStore(window as unknown as UrlWindow), window };
};

describe('UrlRunCategoryStore (FR-FEAT-013)', () => {
    it('reads the categories from ?runs, ignoring unknown ones', () => {
        expect(store('https://example.test/?skiArea=a&runs=nordic,pistes,golf').store.load()).toEqual(['pistes', 'nordic']);
    });

    it('reads an empty ?runs as no runs and a missing one as the default', () => {
        expect(store('https://example.test/?runs=').store.load()).toEqual([]);
        expect(store('https://example.test/?skiArea=a').store.load()).toBeUndefined();
    });

    it('writes the categories, keeps the other parameters and replaces the history entry', () => {
        const { store: runs, window } = store('https://example.test/?skiArea=a');

        runs.save(['hike', 'pistes']);

        expect(window.location.href).toBe('https://example.test/?skiArea=a&runs=pistes%2Chike');
        expect(window.replaced).toHaveLength(1);
    });

    it('leaves the default out', () => {
        const { store: runs, window } = store('https://example.test/?skiArea=a&runs=nordic');

        runs.save(['snow_park', 'pistes']);

        expect(window.location.href).toBe('https://example.test/?skiArea=a');
    });

    it('writes no runs as an empty value', () => {
        const { store: runs, window } = store('https://example.test/');

        runs.save([]);

        expect(window.location.href).toBe('https://example.test/?runs=');
    });
});
