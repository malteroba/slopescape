// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { DomSkiAreaDetails } from '@/adapters/in/ui/dom-ski-area-details';
import { DomFavouriteStar } from '@/adapters/out/dom/favourite-button';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import type { SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { fakeFavourites } from '~/fakes/fake-favourites';
import { FakeSnowPanel } from '~/fakes/fake-snow-panel';
import { FakeWeatherPanel } from '~/fakes/fake-weather-panel';

const AREA: SkiAreaOverview = {
    id: 'a',
    name: 'Area a',
    countryCode: 'AT',
    country: 'Austria',
    location: { lon: 11, lat: 47 },
    liftCount: 3,
    statistics: { runLengthKm: { easy: 12 }, minElevationM: 1000, maxElevationM: 2000 },
};

describe('DomSkiAreaDetails (FR-SEARCH-017)', () => {
    let opened: string[];
    let closed: number;
    let snow: FakeSnowPanel;
    let weather: FakeWeatherPanel;
    let favourites: FavouriteSkiAreas;

    const setup = ({ wide = false, compact = false } = {}): DomSkiAreaDetails => {
        const details = new DomSkiAreaDetails(document, {
            colors: DEFAULT_RENDERING_STYLE.runs.colors,
            units: 'metric',
            wideLayout: { matches: wide, addEventListener: () => undefined },
            phoneLayout: { matches: compact, addEventListener: () => undefined },
            root: document.body,
            onOpen: ({ id }) => opened.push(id),
            snow,
            weather,
            favourite: new DomFavouriteStar(document, favourites),
        });
        details.onClose = () => closed++;
        document.body.replaceChildren(details.element, details.sheetElement);
        return details;
    };
    const card = (): HTMLElement => document.querySelector('.ski-area-card')!;
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1));

    beforeEach(() => {
        opened = [];
        closed = 0;
        snow = new FakeSnowPanel();
        weather = new FakeWeatherPanel();
        favourites = fakeFavourites();
    });

    it('shows the ski area with a button to the 3D view, and closes', () => {
        const details = setup();
        expect(card().hidden).toBe(true);
        details.show(AREA);

        expect(card().hidden).toBe(false);
        expect(card().querySelector('h2')!.textContent).toBe('Area a');
        expect(card().contains(weather.element)).toBe(true);
        expect(weather.shown).toEqual(['a']);
        expect(card().contains(snow.element)).toBe(true);
        expect(snow.shown).toEqual(['a']);
        const open = card().querySelector<HTMLAnchorElement>('.details-open')!;
        expect(open.getAttribute('href')).toBe('?skiArea=a');
        expect(open.textContent).toBe('View in 3D Explore the terrain, lifts and runs in 3D');
        // its own section, the first one below the header, which is the same as in the 3D view
        expect(card().querySelector('.card-body')!.firstElementChild!.contains(open)).toBe(true);
        open.click();
        expect(opened).toEqual(['a']);

        card().querySelector<HTMLButtonElement>('.card-close')!.click();
        expect(closed).toBe(1);
        details.show(undefined);
        expect(card().hidden).toBe(true);
    });

    it('is a modal side sheet that Escape or a click beside it closes', () => {
        const details = setup();
        details.show(AREA);
        expect(details.element.open).toBe(true);
        details.element.close();
        expect(closed).toBe(1);
    });

    it('does not block other pages while it is hidden and comes back with its own', () => {
        const details = setup();
        details.show(AREA);
        details.hide();
        expect(details.element.open).toBe(false);
        details.element.dispatchEvent(new Event('close'));
        expect(closed).toBe(0);
        details.render();
        expect(details.element.open).toBe(true);
    });

    it('cannot be closed on wide screens', () => {
        setup({ wide: true }).show(AREA);
        expect(card().querySelector('.card-close')).toBeNull();
        expect(document.querySelector('dialog')!.open).toBe(false);
    });

    it('shows the runs as a section and the website in the header', () => {
        setup().show({ ...AREA, website: 'https://www.area-a.at/' });
        expect(Array.from(card().querySelectorAll('h3')).map((heading) => heading.textContent)).toEqual(['Runs']);
        expect(card().querySelector('.card-subtitle')!.textContent).toBe('Austria · area-a.at');
        expect(card().querySelector('dl')).toBeNull();
    });

    it('is in the bottom sheet on phones, first in the peek', async () => {
        setup({ compact: true }).show(AREA);
        await settle();
        const sheet = document.querySelector<HTMLElement>('.bottom-sheet')!;
        expect(sheet.contains(card())).toBe(true);
        expect(sheet.hidden).toBe(false);
        expect(sheet.getAttribute('data-state')).toBe('peek');
    });

    it('shows the figures in the chosen units', () => {
        const details = setup();
        details.show(AREA);
        details.setUnits('imperial');
        expect(card().textContent).toContain('7.5 mi');
        expect([snow.units, weather.units]).toEqual(['imperial', 'imperial']);
    });

    it('has a star that makes the ski area a favourite (FR-FAV-002)', () => {
        setup().show(AREA);
        const star = card().querySelector<HTMLButtonElement>('header .favourite-button')!;
        expect(star.getAttribute('aria-pressed')).toBe('false');
        star.click();
        expect(favourites.has('a')).toBe(true);
        expect(star.getAttribute('aria-pressed')).toBe('true');
    });
});
