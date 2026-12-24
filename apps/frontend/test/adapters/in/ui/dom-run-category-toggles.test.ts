// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomRunCategoryToggles } from '@/adapters/in/ui/dom-run-category-toggles';
import type { RunCategory } from '@/domain/ski/run-category';

describe('DomRunCategoryToggles (FR-FEAT-013)', () => {
    it('lists every run category with the shown ones checked', () => {
        const toggles = new DomRunCategoryToggles(document, { execute: async () => undefined }, new Set(['pistes', 'snow_park']));
        const labels = Array.from(toggles.element.querySelectorAll('label'));

        expect(labels.map((label) => label.textContent)).toEqual([
            'Pistes',
            'Freeride',
            'Snow park',
            'Nordic',
            'Ski touring',
            'Sledding',
            'Winter hiking',
            'Other',
        ]);
        expect(labels.map((label) => label.querySelector('input')!.checked)).toEqual([
            true,
            false,
            true,
            false,
            false,
            false,
            false,
            false,
        ]);
    });

    it('forwards the checked categories when one is switched', () => {
        const chosen: RunCategory[][] = [];
        const toggles = new DomRunCategoryToggles(
            document,
            { execute: async (categories) => void chosen.push([...categories]) },
            new Set(['pistes'])
        );
        document.body.replaceChildren(toggles.element);
        const nordic = toggles.element.querySelector<HTMLInputElement>('input[value="nordic"]')!;

        nordic.click();

        expect(chosen).toEqual([['pistes', 'nordic']]);
    });
});
