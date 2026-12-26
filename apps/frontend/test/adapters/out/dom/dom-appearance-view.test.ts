// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { type ColorSchemeQuery, DomAppearanceView } from '@/adapters/out/dom/dom-appearance-view';

function systemQuery(matches: boolean): { query: ColorSchemeQuery; change: (matches: boolean) => void } {
    let listener: () => void = () => undefined;
    const query = { matches, addEventListener: (_type: string, added: () => void) => void (listener = added) };
    return {
        query: query as unknown as ColorSchemeQuery,
        change: (next) => {
            query.matches = next;
            listener();
        },
    };
}

describe('DomAppearanceView (FR-SET-006)', () => {
    it('follows the system, also when it changes', () => {
        const root = document.createElement('div');
        const { query, change } = systemQuery(false);
        new DomAppearanceView(root, query, 'system');
        expect(root.dataset.theme).toBe('light');

        change(true);

        expect(root.dataset.theme).toBe('dark');
    });

    it('overrides the system either way', () => {
        const root = document.createElement('div');
        const { query, change } = systemQuery(true);
        const view = new DomAppearanceView(root, query, 'light');
        change(true);
        expect(root.dataset.theme).toBe('light');

        change(false);
        view.setAppearance('dark');
        expect(root.dataset.theme).toBe('dark');
    });

    it('tells whether it is dark, for the haze of the 3D view', () => {
        const { query, change } = systemQuery(false);
        const view = new DomAppearanceView(document.createElement('div'), query, 'system');
        expect(view.dark).toBe(false);

        change(true);
        expect(view.dark).toBe(true);

        view.setAppearance('light');
        expect(view.dark).toBe(false);
    });
});
