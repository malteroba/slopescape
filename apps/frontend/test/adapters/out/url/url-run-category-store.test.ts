import { describe, expect, it } from 'vitest';
import { UrlRunCategoryStore } from '@/adapters/out/url/url-run-category-store';
import { FakeUrlWindow } from '~/fakes/fake-url-window';

const store = (href: string): { store: UrlRunCategoryStore; window: FakeUrlWindow } => {
    const window = new FakeUrlWindow(href);
    return { store: new UrlRunCategoryStore(window.asWindow), window };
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
