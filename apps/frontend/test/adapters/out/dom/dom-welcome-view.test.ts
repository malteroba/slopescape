// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { DomWelcomeView, WELCOME_CLASS } from '@/adapters/out/dom/dom-welcome-view';
import type { SkiArea } from '@/domain/ski-areas/ski-area';

const area = (id: string, name: string): SkiArea => ({
    id,
    name,
    countryCode: 'AT',
    country: 'Austria',
    region: 'Tyrol',
    activities: ['downhill'],
    bbox: { minLon: 10.9, minLat: 46.9, maxLon: 11.1, maxLat: 47.0 },
    isExcerpt: false,
});

function setup(): { element: HTMLElement; view: DomWelcomeView; selected: SkiArea[] } {
    const element = document.createElement('div');
    element.hidden = true;
    element.innerHTML = '<div class="welcome-tiles"></div>';
    document.body.replaceChildren(element);
    const selected: SkiArea[] = [];
    return { element, view: new DomWelcomeView(element, (chosen) => selected.push(chosen)), selected };
}

describe('DomWelcomeView (FR-SEARCH-012)', () => {
    it('shows and hides the start screen and marks the page while it shows', () => {
        const { element, view } = setup();

        view.show({ popular: [] });
        expect(element.hidden).toBe(false);
        expect(document.body.classList.contains(WELCOME_CLASS)).toBe(true);

        view.hide();
        expect(element.hidden).toBe(true);
        expect(document.body.classList.contains(WELCOME_CLASS)).toBe(false);
    });

    it('lists the popular ski areas as tiles with name and location and reports a click', () => {
        const { element, view, selected } = setup();

        view.show({ popular: [area('a', 'Sölden'), area('b', 'Ischgl')] });
        const tiles = [...element.querySelectorAll<HTMLButtonElement>('.welcome-tiles button')];

        expect(tiles.map((tile) => tile.textContent)).toEqual(['SöldenTyrol, Austria', 'IschglTyrol, Austria']);
        tiles[1]!.click();
        expect(selected.map((chosen) => chosen.id)).toEqual(['b']);
    });

    it('replaces the tiles when shown again and shows none without ski areas', () => {
        const { element, view } = setup();

        view.show({ popular: [area('a', 'Sölden')] });
        view.show({ popular: [] });

        expect(element.querySelector('.welcome-tiles')!.children).toHaveLength(0);
    });
});

describe('DomWelcomeView button to the list (FR-SEARCH-015)', () => {
    it('opens the list of all ski areas', () => {
        const element = document.createElement('div');
        element.innerHTML = '<div class="welcome-tiles"></div><button class="welcome-browse">Browse</button>';
        let opened = 0;
        new DomWelcomeView(
            element,
            () => undefined,
            () => void opened++
        );

        element.querySelector('button')!.click();

        expect(opened).toBe(1);
    });
});
