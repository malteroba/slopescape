// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { APP_TITLE, DomSkiAreaView, EXCERPT_HINT } from '@/adapters/out/dom/dom-ski-area-view';
import { type SkiArea, skiAreaLabel } from '@/domain/ski-area';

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

const setup = (): { view: DomSkiAreaView; texts: string[]; hint: HTMLElement; page: { title: string } } => {
    const texts: string[] = [];
    const hint = document.createElement('div');
    hint.hidden = true;
    const page = { title: APP_TITLE };
    return {
        view: new DomSkiAreaView({ showSkiArea: (area) => void texts.push(area ? skiAreaLabel(area) : '') }, hint, page),
        texts,
        hint,
        page,
    };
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

    it('uses the ski area name as tab title and resets it without ski area (FR-SEARCH-010)', () => {
        const { view, page } = setup();

        view.showSkiArea(area(false));
        expect(page.title).toBe('Dolomiti Superski – SlopeScape');

        view.showSkiArea(undefined);
        expect(page.title).toBe(APP_TITLE);
    });
});
