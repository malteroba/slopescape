// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomObjectCategoryToggles } from '@/adapters/in/ui/dom-object-category-toggles';
import type { ObjectCategory } from '@/domain/settings/object-category';

describe('DomObjectCategoryToggles (FR-FEAT-006)', () => {
    it('lists the objects under "Objects" and forwards the ones switched on', () => {
        const chosen: ObjectCategory[][] = [];
        const toggles = new DomObjectCategoryToggles(
            document,
            { execute: async (categories) => void chosen.push([...categories]) },
            new Set(['forests', 'water'])
        );
        document.body.replaceChildren(toggles.element);

        expect(toggles.element.querySelector('legend')!.textContent).toBe('Objects');
        expect([...toggles.element.querySelectorAll('label')].map((label) => label.textContent)).toEqual([
            'Forests',
            'Buildings',
            'Water',
            'Roads',
            'Rocks',
            'Avalanche barriers',
        ]);

        toggles.element.querySelector<HTMLInputElement>('input[value="forests"]')!.click();

        expect(chosen).toEqual([['water']]);
    });
});
