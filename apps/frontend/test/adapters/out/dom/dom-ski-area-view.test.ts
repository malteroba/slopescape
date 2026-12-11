// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomSkiAreaView, EXCERPT_HINT } from '@/adapters/out/dom/dom-ski-area-view';
import type { SkiArea } from '@/domain/ski-area';

const area = (isExcerpt: boolean): SkiArea => ({
    id: 'osm-relation-1',
    name: 'Dolomiti Superski',
    countryCode: 'IT',
    country: 'Italy',
    region: 'Trentino',
    activities: ['downhill'],
    bbox: { minLon: 11, minLat: 46, maxLon: 11.2, maxLat: 46.2 },
    isExcerpt,
});

const setup = (): { view: DomSkiAreaView; texts: string[]; hint: HTMLElement } => {
    const texts: string[] = [];
    const hint = document.createElement('div');
    hint.hidden = true;
    return { view: new DomSkiAreaView({ showText: (text) => void texts.push(text) }, hint), texts, hint };
};

describe('DomSkiAreaView', () => {
    it('shows the label and the excerpt hint for excerpts', () => {
        const { view, texts, hint } = setup();

        view.showSkiArea(area(true));

        expect(texts).toEqual(['Dolomiti Superski (Trentino, Italy)']);
        expect(hint.hidden).toBe(false);
        expect(hint.textContent).toBe(EXCERPT_HINT);
    });

    it('hides the hint for complete ski areas and clears everything without ski area', () => {
        const { view, texts, hint } = setup();
        view.showSkiArea(area(true));

        view.showSkiArea(area(false));
        expect(hint.hidden).toBe(true);

        view.showSkiArea(undefined);
        expect(texts.at(-1)).toBe('');
        expect(hint.hidden).toBe(true);
    });
});
