// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { APP_TITLE, DomSkiAreaView } from '@/adapters/out/dom/dom-ski-area-view';
import { DomFavouriteStar } from '@/adapters/out/dom/favourite-button';
import { EXCERPT_HINT } from '@/adapters/out/dom/ski-area-card';
import type { SkiArea, SkiAreaStatistics } from '@/domain/ski-areas/ski-area';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { fakeFavourites } from '~/fakes/fake-favourites';
import { FakeSnowPanel } from '~/fakes/fake-snow-panel';
import { FakeWeatherPanel } from '~/fakes/fake-weather-panel';

const area = (extra: Partial<SkiArea> = {}): SkiArea => ({
    id: 'osm-relation-1',
    name: 'Obertauern',
    countryCode: 'AT',
    country: 'Austria',
    region: 'Salzburg',
    activities: ['downhill'],
    bbox: { minLon: 13.5, minLat: 47.2, maxLon: 13.6, maxLat: 47.3 },
    isExcerpt: false,
    ...extra,
});

const STATISTICS: SkiAreaStatistics = {
    runLengthKm: { intermediate: 26.6, other: 16.6, easy: 40.4 },
    minElevationM: 1627.6,
    maxElevationM: 2296.9,
};

function setup(): {
    view: DomSkiAreaView;
    card: HTMLElement;
    shown: (string | undefined)[];
    page: { title: string };
    snow: FakeSnowPanel;
    weather: FakeWeatherPanel;
} {
    const card = document.createElement('section');
    document.body.replaceChildren(card);
    const shown: (string | undefined)[] = [];
    const page = { title: APP_TITLE };
    const snow = new FakeSnowPanel();
    const weather = new FakeWeatherPanel();
    const view = new DomSkiAreaView({
        searchBox: { showSkiArea: (shownArea) => void shown.push(shownArea?.id) },
        card,
        page,
        colors: DEFAULT_RENDERING_STYLE.runs.colors,
        snow,
        weather,
        favourite: new DomFavouriteStar(document, fakeFavourites(area())),
    });
    return { view, card, shown, page, snow, weather };
}

const sections = (card: HTMLElement): (string | null)[] =>
    [...card.querySelectorAll('.card-section h3')].map((heading) => heading.textContent);
const runs = (card: HTMLElement): (string | null)[] => [...card.querySelectorAll('.run-lengths li')].map((item) => item.textContent);
const keyFigures = (card: HTMLElement): (string | null)[] =>
    [...card.querySelectorAll('header .key-figures li')].map(
        (item) => `${item.textContent} ${item.querySelector('[role="img"]')!.getAttribute('aria-label')}`
    );

describe('DomSkiAreaView (FR-SEARCH-013)', () => {
    it('keeps weather and snow reliability below the figures (FR-SNOW-001, FR-WEATHER-003)', () => {
        const { view, card, snow, weather } = setup();
        view.showSkiArea(area({ statistics: STATISTICS }));
        expect(card.querySelector('.card-body')!.lastElementChild).toBe(snow.element);
        expect(snow.element.previousElementSibling).toBe(weather.element);
        view.setUnits('imperial');
        expect([snow.units, weather.units]).toEqual(['imperial', 'imperial']);
        expect(card.contains(weather.element)).toBe(true);
        view.showSkiArea(undefined);
        expect(snow.shown).toEqual(['osm-relation-1', undefined]);
        expect(weather.shown).toEqual(['osm-relation-1', undefined]);
    });

    it('shows name, location and the run lengths by difficulty, their sum and the elevations', () => {
        const { view, card, shown } = setup();

        view.showSkiArea(area({ statistics: STATISTICS }));

        expect(shown).toEqual(['osm-relation-1']);
        expect(card.hidden).toBe(false);
        expect(card.querySelector('h2')!.textContent).toBe('Obertauern');
        expect(card.querySelector('h2')!.title).toBe('Obertauern');
        expect(card.querySelector('.card-subtitle')!.textContent).toBe('Salzburg, Austria');
        expect(keyFigures(card)).toEqual(['67.0 km Runs', '1,628 – 2,297 m Elevation']);
        expect(runs(card)).toEqual(['Easy 40.4 km', 'Intermediate 26.6 km']);
        expect(sections(card)).toEqual(['Runs']);
        expect(card.querySelector('.ski-area-excerpt')).toBeNull();
    });

    it('shows the shares of the difficulties as a bar in the run colours', () => {
        const { view, card } = setup();

        view.showSkiArea(area({ statistics: STATISTICS }));

        const parts = [...card.querySelectorAll<HTMLElement>('.run-length-bar span')];
        const dots = [...card.querySelectorAll<HTMLElement>('.run-length-dot')];
        expect(parts.map((part) => Number(part.style.flexGrow))).toEqual([40400, 26600]);
        const color = (element: HTMLElement): string => element.style.getPropertyValue('--run-color');
        expect(parts.map(color)).toEqual(['#1f6fd1', '#d62828']);
        expect(dots.map(color)).toEqual(parts.map(color));
        expect(card.querySelector('.run-length-bar')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('keeps the header apart from the body, which scrolls on its own', () => {
        const { view, card } = setup();

        view.showSkiArea(area({ statistics: STATISTICS, isExcerpt: true }));

        expect([...card.children].map((child) => child.tagName.toLowerCase())).toEqual(['header', 'div']);
        expect(card.lastElementChild!.className).toBe('card-body');
        expect(card.querySelector('.card-body > .ski-area-excerpt')).not.toBeNull();
        expect(card.querySelector('.card-body > .card-section')).not.toBeNull();
    });

    it('changes the units of the shown figures, computed ones included (FR-SET-004)', () => {
        const { view, card } = setup();
        view.showSkiArea(area({ statistics: { runLengthKm: {} } }));
        view.showComputedStatistics({ runLengthKm: { easy: 10 }, estimatedRunLengthKm: {}, minElevationM: 1000, maxElevationM: 2000 });

        view.setUnits('imperial');

        expect(keyFigures(card)).toEqual(['6.2 mi Runs', '3,281 – 6,562 ft Elevation']);
        expect(runs(card)).toEqual(['Easy 6.2 mi']);
        expect(sections(card)).toEqual(['Runs']);
    });

    it('shows the number of lifts and the website as a link in a new tab', () => {
        const { view, card } = setup();

        view.showSkiArea(area({ statistics: STATISTICS, liftCount: 26, website: 'https://www.obertauern.com/' }));

        expect(keyFigures(card)).toEqual(['67.0 km Runs', '26 Lifts', '1,628 – 2,297 m Elevation']);
        expect(card.querySelector('header .card-subtitle')!.textContent).toBe('Salzburg, Austria · obertauern.com');
        const link = card.querySelector<HTMLAnchorElement>('header a')!;
        expect([link.href, link.target, link.rel]).toEqual(['https://www.obertauern.com/', '_blank', 'noopener noreferrer']);
    });

    it('leaves out the number of lifts when there are none', () => {
        const { view, card } = setup();

        view.showSkiArea(area({ statistics: STATISTICS, liftCount: 0 }));

        expect(keyFigures(card)).toEqual(['67.0 km Runs', '1,628 – 2,297 m Elevation']);
    });

    it('shows the excerpt hint for excerpts (FR-SEARCH-005)', () => {
        const { view, card } = setup();

        view.showSkiArea(area({ isExcerpt: true, statistics: STATISTICS }));

        expect(card.querySelector('.ski-area-excerpt')!.textContent).toBe(EXCERPT_HINT);
    });

    it('fills in computed figures where the statistics lack them', () => {
        const { view, card } = setup();
        view.showSkiArea(area({ statistics: { runLengthKm: { easy: 2 } } }));
        expect(keyFigures(card)).toEqual(['2.0 km Runs']);
        expect(sections(card)).toEqual(['Runs']);

        view.showComputedStatistics({ runLengthKm: { advanced: 9 }, estimatedRunLengthKm: {}, minElevationM: 1000, maxElevationM: 1500 });

        expect(runs(card)).toEqual(['Easy 2.0 km']);
        expect(keyFigures(card)).toEqual(['2.0 km Runs', '1,000 – 1,500 m Elevation']);
        expect(sections(card)).toEqual(['Runs']);
    });

    it('says when there are no figures at all, but not while they are being computed', () => {
        const { view, card } = setup();
        view.showSkiArea(area());
        expect(card.querySelector('.ski-area-empty')).toBeNull();

        view.showComputedStatistics({ runLengthKm: {}, estimatedRunLengthKm: {} });

        expect(card.querySelector('.ski-area-empty')!.textContent).toBe('No figures available.');
    });

    it('cannot be closed while the ski area is shown', () => {
        const { view, card } = setup();
        view.showSkiArea(area({ statistics: STATISTICS }));

        expect(card.querySelector('.card-close')).toBeNull();
    });

    it('hides the card and resets the tab title without ski area (FR-SEARCH-010)', () => {
        const { view, card, page } = setup();
        view.showSkiArea(area({ statistics: STATISTICS }));
        expect(page.title).toBe('Obertauern – SlopeScape');

        view.showSkiArea(undefined);

        expect(card.hidden).toBe(true);
        expect(card.children).toHaveLength(0);
        expect(page.title).toBe(APP_TITLE);
    });

    it('has a star for the shown ski area, filled for a favourite (FR-FAV-002)', () => {
        const { view, card } = setup();
        view.showSkiArea(area());
        const star = card.querySelector<HTMLButtonElement>('header .favourite-button')!;
        expect(star.getAttribute('aria-pressed')).toBe('true');
        expect(star.getAttribute('aria-label')).toBe('Favourite: Obertauern');
        view.showSkiArea(area({ id: 'other', name: 'Other' }));
        expect(card.querySelector('.favourite-button')!.getAttribute('aria-pressed')).toBe('false');
    });

    it('animates the star when it is pressed, not when another ski area is shown', () => {
        const { view, card } = setup();
        view.showSkiArea(area());
        const star = card.querySelector<HTMLButtonElement>('header .favourite-button')!;
        expect(star.dataset['justPressed']).toBeUndefined();

        star.click();
        expect(star.dataset['justPressed']).toBe('unmarked');
        star.click();
        expect(star.dataset['justPressed']).toBe('marked');
        star.querySelector('.icon')!.dispatchEvent(new Event('animationend'));
        expect(star.dataset['justPressed']).toBeUndefined();

        star.click();
        view.showSkiArea(area({ id: 'other', name: 'Other' }));
        expect(star.dataset['justPressed']).toBeUndefined();
    });
});
