// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomLabelCategoryToggles } from '@/adapters/in/ui/dom-label-category-toggles';
import type { LabelCategory } from '@/domain/map-data/label-category';

describe('DomLabelCategoryToggles', () => {
    it('lists peaks, places, restaurants, ski services, medical places, lift stations, public transport and parking under "Labels" and forwards the checked ones', () => {
        const chosen: LabelCategory[][] = [];
        const toggles = new DomLabelCategoryToggles(
            document,
            { execute: async (categories) => void chosen.push([...categories]) },
            new Set(['peaks', 'places'])
        );
        document.body.replaceChildren(toggles.element);

        expect(toggles.element.querySelector('legend')!.textContent).toBe('Labels');
        expect(Array.from(toggles.element.querySelectorAll('label')).map((label) => label.textContent)).toEqual([
            'Peaks',
            'Places',
            'Restaurants',
            'Ski services',
            'Medical',
            'Lift stations',
            'Public transport',
            'Parking',
        ]);

        toggles.element.querySelector<HTMLInputElement>('input[value="peaks"]')!.click();

        expect(chosen).toEqual([['places']]);
    });
});
