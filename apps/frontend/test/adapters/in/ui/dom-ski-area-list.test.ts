// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomSkiAreaDetails } from '@/adapters/in/ui/dom-ski-area-details';
import { DomSkiAreaList, LIST_CLASS, LIST_TITLE } from '@/adapters/in/ui/dom-ski-area-list';
import { DomSkiAreaMapPanel, type SkiAreaMap } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { DomFavouriteStar } from '@/adapters/out/dom/favourite-button';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListQuery, type SkiAreaOverview } from '@/domain/ski-areas/ski-area-list';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { fakeFavourites } from '~/fakes/fake-favourites';
import { FakeSnowPanel } from '~/fakes/fake-snow-panel';
import { FakeWeatherPanel } from '~/fakes/fake-weather-panel';

const QUERY: SkiAreaListQuery = { tab: 'list', filter: NO_FILTER, sort: DEFAULT_SORT };

const area = (name: string, easyKm: number, overrides: Partial<SkiAreaOverview> = {}): SkiAreaOverview => ({
    id: `id-${name}`,
    name,
    countryCode: 'AT',
    country: 'Austria',
    region: 'Tyrol',
    liftCount: 5,
    location: { lon: 11, lat: 47 },
    statistics: { runLengthKm: { easy: easyKm }, minElevationM: 1000, maxElevationM: 2000 },
    ...overrides,
});

const AREAS = [
    area('Small', 3),
    area('Large', 120, { liftCount: 40, snowReliability: { snowDaysPercent: 73 } }),
    area('Swiss', 30, { countryCode: 'CH', country: 'Switzerland', region: 'Valais' }),
    { id: 'id-Unknown', name: 'Unknown', countryCode: 'CH', country: 'Switzerland', location: { lon: 8, lat: 46 } },
];

describe('DomSkiAreaList (FR-SEARCH-015)', () => {
    let element: HTMLElement;
    let list: DomSkiAreaList;
    let selected: string[];
    let favourites: FavouriteSkiAreas;
    let saved: SkiAreaListQuery[];
    let wide: { matches: boolean; addEventListener: (type: string, listener: () => void) => void };
    let extraWide: { matches: boolean; addEventListener: (type: string, listener: () => void) => void };
    let extraWideChanged: () => void;
    let mapShows: string[][];
    let compact: boolean;
    let chooseOnMap: (id: string | undefined) => void;
    let layoutChanged: () => void;
    let weather: FakeWeatherPanel;

    beforeEach(() => {
        vi.useFakeTimers();
        element = document.createElement('main');
        element.hidden = true;
        document.body.replaceChildren(element);
        selected = [];
        favourites = fakeFavourites();
        saved = [];
        wide = { matches: false, addEventListener: (_type, listener) => void (layoutChanged = listener) };
        extraWide = { matches: false, addEventListener: (_type, listener) => void (extraWideChanged = listener) };
        mapShows = [];
        compact = false;
        const map: SkiAreaMap = {
            anyVisible: true,
            showEntries: (entries) => void mapShows.push(entries.map((entry) => entry.area.name)),
            select: () => undefined,
            fitEntries: () => undefined,
            setCovered: () => undefined,
            reveal: () => undefined,
            resize: () => undefined,
        };
        const phoneLayout = {
            get matches() {
                return compact;
            },
            addEventListener: () => undefined,
        };
        weather = new FakeWeatherPanel();
        const details = new DomSkiAreaDetails(document, {
            colors: DEFAULT_RENDERING_STYLE.runs.colors,
            units: 'metric',
            wideLayout: { ...wide, addEventListener: () => undefined },
            phoneLayout,
            root: element,
            onOpen: (area) => list.open(area),
            snow: new FakeSnowPanel(),
            weather,
            favourite: new DomFavouriteStar(document, favourites),
        });
        list = new DomSkiAreaList(element, {
            details,
            map: new DomSkiAreaMapPanel(document, {
                details,
                createMap: async (_container, onSelect) => {
                    chooseOnMap = onSelect;
                    return map;
                },
            }),
            favourites,
            colors: DEFAULT_RENDERING_STYLE.runs.colors,
            units: 'metric',
            wideLayout: wide as unknown as MediaQueryList,
            extraWideLayout: extraWide as unknown as MediaQueryList,
            phoneLayout,
            onOpen: (chosen) => selected.push(chosen.id),
            onQueryChange: (query) => saved.push(query),
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const query = <T extends Element = HTMLElement>(selector: string): T => element.querySelector<T>(selector)!;
    const names = (): (string | null)[] => Array.from(element.querySelectorAll('td.list-name a')).map((link) => link.textContent);
    const summary = (): string | null => query('.list-results footer p').textContent;
    const button = (text: string): HTMLButtonElement =>
        Array.from(element.querySelectorAll('button')).find((candidate) => candidate.textContent.startsWith(text))!;
    const choose = (label: string, value: string): void => {
        const select = query<HTMLSelectElement>(`select[aria-label="${label}"]`);
        select.value = value;
        select.dispatchEvent(new Event('change'));
    };
    const countryField = (): HTMLInputElement => query('.country-field input');
    const countries = (): string[] => Array.from(element.querySelectorAll('#country-listbox li')).map((option) => option.textContent);
    const addCountry = (name: string): void => {
        countryField().click();
        Array.from(element.querySelectorAll<HTMLElement>('#country-listbox li'))
            .find((option) => option.textContent.startsWith(name))!
            .click();
    };
    const type = (text: string): void => {
        countryField().value = text;
        countryField().dispatchEvent(new Event('input'));
    };
    const press = (key: string): KeyboardEvent => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        countryField().dispatchEvent(event);
        return event;
    };
    const showAll = (): void => {
        list.show(QUERY);
        list.showAreas(AREAS);
    };

    it('shows the page while the ski areas load, then the largest first', () => {
        list.show(QUERY);
        expect(element.hidden).toBe(false);
        expect(document.body.classList.contains(LIST_CLASS)).toBe(true);
        expect(document.title).toBe(LIST_TITLE);
        expect(summary()).toBe('Loading ski areas…');

        list.showAreas(AREAS);
        expect(names()).toEqual(['Large', 'Swiss', 'Small', 'Unknown']);
        expect(summary()).toBe('4 ski areas');
        expect(query('.list-results caption').textContent).toBe('4 ski areas');
        const cells = Array.from(query('tbody tr').children).map((cell) => cell.textContent);
        expect(cells).toEqual(['LargeTyrol, Austria', '120.0 km40 lifts', '1000 – 2000 m', '73 %', '']);
        expect(element.querySelector('tbody tr:last-child .list-runs')!.textContent).toBe('unknown');
        expect(query('.list-snow .snowflakes').getAttribute('aria-label')).toBe('3 of 5 snowflakes');
        const unrated = element.querySelector('tbody tr:last-child .list-snow')!;
        expect(unrated.textContent).toBe('No data');
        expect(unrated.querySelector('.snowflakes.unknown')!.getAttribute('aria-hidden')).toBe('true');
        expect(query('th.list-snow .beta-tag').textContent).toBe('Beta');
    });

    it('shows the filtered ski areas on the map in the second tab (FR-SEARCH-017)', async () => {
        showAll();
        const [listTab, mapTab] = Array.from(element.querySelectorAll<HTMLElement>('[role="tab"]'));
        mapTab!.click();
        await vi.advanceTimersByTimeAsync(1000);

        expect(mapTab!.getAttribute('aria-selected')).toBe('true');
        expect(query('.list-results').hidden).toBe(true);
        expect(query('.list-map').hidden).toBe(false);
        expect(saved.at(-1)!.tab).toBe('map');

        addCountry('Switzerland');
        expect(mapShows.at(-1)).toEqual(['Swiss', 'Unknown']);
        expect(query('.list-count').textContent).toBe('2 ski areas');

        mapTab!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        expect(document.activeElement).toBe(listTab);
        expect(query('.list-map').hidden).toBe(true);
        expect(names()).toEqual(['Swiss', 'Unknown']);
    });

    it('shows a failure', () => {
        list.show(QUERY);
        list.showError('not ready yet');
        expect(summary()).toBe('not ready yet');
    });

    it('starts with the filters it is given', () => {
        list.show({ tab: 'list', filter: { ...NO_FILTER, text: 'swiss' }, sort: DEFAULT_SORT });
        list.showAreas(AREAS);
        expect(query<HTMLInputElement>('.list-search input').value).toBe('swiss');
        expect(names()).toEqual(['Swiss']);
    });

    it('sorts by a column, and in the other direction with a second click', () => {
        showAll();
        const header = button('Ski area').closest('th')!;

        button('Ski area').click();
        expect(names()).toEqual(['Large', 'Small', 'Swiss', 'Unknown']);
        expect(header.getAttribute('aria-sort')).toBe('ascending');

        button('Ski area').click();
        expect(names()[0]).toBe('Unknown');
        expect(header.getAttribute('aria-sort')).toBe('descending');
        expect(query<HTMLSelectElement>('.list-sort').value).toBe('name descending');
    });

    it('sorts by the select of the cards', () => {
        showAll();
        choose('Sort by', 'name ascending');
        expect(names()[0]).toBe('Large');
    });

    it('filters by country and removes it by its chip', () => {
        showAll();
        addCountry('Switzerland');
        expect(names()).toEqual(['Swiss', 'Unknown']);
        expect(query('.list-filter-button').getAttribute('aria-label')).toBe('Filters (1)');
        expect(query('.list-filter-badge').textContent).toBe('1');

        query<HTMLButtonElement>('[aria-label="Remove Switzerland"]').click();
        expect(names()).toHaveLength(4);
    });

    it('offers the countries not chosen yet with their number of ski areas', () => {
        showAll();
        expect(query('#country-listbox').hidden).toBe(true);
        countryField().click();
        expect(countryField().getAttribute('aria-expanded')).toBe('true');
        expect(countries()).toEqual(['Austria 2', 'Switzerland 2']);

        addCountry('Austria');
        expect(query('#country-listbox').hidden).toBe(true);
        countryField().click();
        expect(countries()).toEqual(['Switzerland 2']);
    });

    it('keeps password managers out of the country field', () => {
        expect(countryField().labels![0]!.textContent).toBe('Add country');
        for (const name of ['data-1p-ignore', 'data-bwignore', 'data-lpignore', 'data-form-type']) {
            expect(countryField().hasAttribute(name)).toBe(true);
        }
    });

    it('completes a typed country with Enter', () => {
        showAll();
        type('swi');
        expect(countries()).toEqual(['Switzerland 2']);
        expect(countryField().getAttribute('aria-activedescendant')).toBe('country-listbox-0');
        press('Enter');
        expect(names()).toEqual(['Swiss', 'Unknown']);
        expect(countryField().value).toBe('');

        type('nowhere');
        expect(query('.country-field p').textContent).toBe('No country found');
        press('Enter');
        expect(names()).toEqual(['Swiss', 'Unknown']);
    });

    it('chooses a country with the arrow keys; Escape closes its list before the filters', () => {
        showAll();
        press('ArrowDown');
        press('ArrowDown');
        expect(query('#country-listbox [aria-selected="true"]').textContent).toBe('Switzerland 2');
        expect(press('Escape').defaultPrevented).toBe(true);
        expect(query('#country-listbox').hidden).toBe(true);
        expect(press('Escape').defaultPrevented).toBe(false);

        press('ArrowUp');
        press('Enter');
        expect(names()).toEqual(['Swiss', 'Unknown']);
    });

    it('sorts and filters by the snow reliability, ski areas without one come last (FR-SNOW-003)', () => {
        showAll();
        button('Snow reliability').click();
        expect(names()).toEqual(['Large', 'Small', 'Swiss', 'Unknown']);

        const atLeast = (count: number): HTMLButtonElement => query(`[aria-label="At least ${count} snowflakes"]`);
        atLeast(3).click();
        expect(names()).toEqual(['Large']);
        atLeast(4).click();
        expect(names()).toEqual([]);
        atLeast(4).click();
        expect(names()).toHaveLength(4);
    });

    it('says so when nothing matches', () => {
        showAll();
        const field = query<HTMLInputElement>('.list-search input');
        field.value = 'nowhere';
        field.dispatchEvent(new Event('input'));
        expect(summary()).toContain('No ski area matches');
    });

    it('resets the filters but not the text', () => {
        list.show({ tab: 'list', filter: { ...NO_FILTER, text: 's', snowflakes: 3, countries: ['AT'] }, sort: DEFAULT_SORT });
        list.showAreas(AREAS);
        button('Reset').click();
        vi.runAllTimers();
        expect(saved).toEqual([{ tab: 'list', filter: { ...NO_FILTER, text: 's' }, sort: DEFAULT_SORT }]);
    });

    it('shows long lists in parts', () => {
        list.show(QUERY);
        list.showAreas(Array.from({ length: 70 }, (_, i) => area(`Area ${i}`, i + 1)));
        expect(names()).toHaveLength(50);
        expect(summary()).toBe('50 of 70 ski areas');
        button('Show more').click();
        expect(names()).toHaveLength(70);
        expect(button('Show more').hidden).toBe(true);
    });

    it('keeps the filters once they have settled (FR-SEARCH-016)', () => {
        showAll();
        query('[aria-label="At least 1 snowflakes"], [aria-label="At least 1 snowflake"]').click();
        choose('Sort by', 'lifts descending');
        expect(saved).toEqual([]);
        vi.runAllTimers();
        expect(saved).toHaveLength(1);
        expect(saved[0]!.sort).toEqual({ key: 'lifts', descending: true });
    });

    it('keeps pending filters before opening a ski area, and drops them when left otherwise', () => {
        showAll();
        query('[aria-label="At least 1 snowflakes"], [aria-label="At least 1 snowflake"]').click();
        query('tbody tr').click();
        query('.details-open').click();
        expect(saved).toHaveLength(1);
        expect(selected).toEqual(['id-Large']);

        query('[aria-label="At least 1 snowflakes"], [aria-label="At least 1 snowflake"]').click();
        list.hide();
        vi.runAllTimers();
        expect(saved).toHaveLength(1);
        expect(element.hidden).toBe(true);
        expect(document.body.classList.contains(LIST_CLASS)).toBe(false);
    });

    it('links the ski areas and leaves a click for a new tab to the browser', () => {
        showAll();
        const link = query<HTMLAnchorElement>('td.list-name a');
        expect(link.getAttribute('href')).toBe('?skiArea=id-Large');
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
        expect(selected).toEqual([]);
    });

    it('changes the units', () => {
        showAll();
        list.setUnits('imperial');
        expect(query('td.list-runs span').textContent).toBe('74.6 mi');
    });

    it('opens the filters as a modal dialog over list and map (FR-SEARCH-015)', () => {
        showAll();
        const dialog = query<HTMLDialogElement>('#ski-area-filters');
        const showModal = vi.spyOn(dialog, 'showModal');
        for (const tab of ['List', 'Map']) {
            button(tab).click();
            expect(dialog.open).toBe(false);
            button('Filters').click();
            expect(dialog.open).toBe(true);
            button('Show 4 ski areas').click();
            expect(dialog.open).toBe(false);
        }
        expect(showModal).toHaveBeenCalledTimes(2);
    });

    describe('filters on extra-wide screens (FR-SEARCH-015)', () => {
        const dialog = (): HTMLDialogElement => query<HTMLDialogElement>('#ski-area-filters');
        const toggle = (): HTMLElement => query('.list-filter-button');
        const setExtraWide = (matches: boolean): void => {
            extraWide.matches = matches;
            extraWideChanged();
        };

        it('are a column that its button opens and closes, without blocking the page', () => {
            setExtraWide(true);
            showAll();
            const showModal = vi.spyOn(dialog(), 'showModal');
            expect(toggle().getAttribute('aria-expanded')).toBe('false');
            toggle().click();
            expect([dialog().open, toggle().getAttribute('aria-expanded')]).toEqual([true, 'true']);
            button('Map').click();
            expect(dialog().open).toBe(true);
            toggle().click();
            expect([dialog().open, toggle().getAttribute('aria-expanded')]).toEqual([false, 'false']);
            expect(showModal).not.toHaveBeenCalled();
        });

        it('stay open when the window grows, and close when it shrinks', () => {
            showAll();
            toggle().click();
            const show = vi.spyOn(dialog(), 'show');
            setExtraWide(true);
            expect([dialog().open, show.mock.calls.length]).toEqual([true, 1]);
            setExtraWide(false);
            expect(dialog().open).toBe(false);
            expect(toggle().getAttribute('aria-haspopup')).toBe('dialog');
        });
    });

    describe('details (FR-SEARCH-017)', () => {
        const card = (): HTMLElement => query('.ski-area-card');
        const title = (): string | null | undefined => (card().hidden ? undefined : card().querySelector('h2')!.textContent);
        const current = (): string | null | undefined => element.querySelector('[aria-current]')?.textContent;
        const row = (index: number): HTMLElement => element.querySelectorAll<HTMLElement>('tbody tr')[index]!;
        const openMap = async (): Promise<void> => {
            button('Map').click();
            await vi.advanceTimersByTimeAsync(1000);
        };

        it('show for a click on a row, until they are closed', () => {
            showAll();
            expect(title()).toBeUndefined();
            row(1).click();
            expect([title(), current()]).toEqual(['Swiss', 'Swiss']);
            expect(selected).toEqual([]);

            query<HTMLButtonElement>('.card-close').click();
            expect([title(), current()]).toEqual([undefined, undefined]);
            expect(document.activeElement).toBe(row(1).querySelector('a'));
        });

        it('are the same on list and map', async () => {
            showAll();
            row(1).click();
            await openMap();
            expect(title()).toBe('Swiss');
            chooseOnMap('id-Large');
            button('List').click();
            expect([title(), current()]).toEqual(['Large', 'Large']);
            await openMap();
            chooseOnMap(undefined);
            expect(title()).toBeUndefined();
        });

        it('close once a filter removes the ski area', () => {
            showAll();
            row(1).click();
            addCountry('Switzerland');
            vi.runAllTimers();
            expect(title()).toBe('Swiss');
            addCountry('Austria');
            query<HTMLButtonElement>('[aria-label="Remove Switzerland"]').click();
            vi.runAllTimers();
            expect(title()).toBeUndefined();
        });

        it('are left out by the list on phones and tablets, which opens the ski area', () => {
            compact = true;
            showAll();
            row(1).click();
            expect(selected).toEqual(['id-Swiss']);
            expect(title()).toBeUndefined();
        });

        it('show the first result on wide screens until the user chooses another one', async () => {
            wide.matches = true;
            showAll();
            expect([title(), current()]).toEqual(['Large', 'Large']);
            button('Ski area').click();
            button('Ski area').click();
            vi.runAllTimers();
            expect(title()).toBe('Unknown');

            row(1).click();
            button('Ski area').click();
            vi.runAllTimers();
            expect(title()).toBe('Swiss');

            // never empty while there are results
            await openMap();
            chooseOnMap(undefined);
            expect(title()).toBe('Swiss');
            addCountry('Austria');
            vi.runAllTimers();
            expect(title()).toBe('Large');
        });

        it('wait until the filters have settled before they show another ski area', () => {
            wide.matches = true;
            showAll();
            addCountry('Switzerland');
            expect(weather.shown).toEqual(['id-Large']);
            vi.runAllTimers();
            expect(weather.shown).toEqual(['id-Large', 'id-Swiss']);
        });

        it('come and go with the width of the window', () => {
            showAll();
            wide.matches = true;
            layoutChanged();
            expect(title()).toBe('Large');
            wide.matches = false;
            layoutChanged();
            expect(title()).toBeUndefined();
        });
    });

    describe('favourites (FR-FAV-002/003)', () => {
        const stars = (): HTMLButtonElement[] => [...element.querySelectorAll<HTMLButtonElement>('tbody .favourite-button')];
        const names = (): (string | null)[] => [...element.querySelectorAll('tbody a')].map(({ textContent }) => textContent);
        const pressed = (): (string | null)[] => stars().map((star) => star.getAttribute('aria-pressed'));

        beforeEach(() => {
            list.show(QUERY);
            list.showAreas(AREAS);
        });

        it('has a star in each row that does not open the ski area and keeps the focus', () => {
            stars()[1]!.focus();
            stars()[1]!.click();

            expect(favourites.has('id-Swiss')).toBe(true);
            expect(selected).toEqual([]);
            expect(pressed()).toEqual(['false', 'true', 'false', 'false']);
            expect(document.activeElement).toBe(stars()[1]);
        });

        it('animates only the star pressed, in the row made anew', () => {
            const animated = (): (string | undefined)[] => stars().map((star) => star.dataset['justPressed']);
            stars()[1]!.click();
            expect(animated()).toEqual([undefined, 'marked', undefined, undefined]);

            stars()[1]!.click();
            expect(animated()).toEqual([undefined, 'unmarked', undefined, undefined]);
        });

        it('shows only the favourites when asked to, up to date', () => {
            favourites.toggle(AREAS[0]!);
            favourites.toggle(AREAS[2]!);
            query<HTMLInputElement>('.filter-favourites input').click();
            vi.runAllTimers();

            expect(names()).toEqual(['Swiss', 'Small']);
            expect(saved.at(-1)!.filter).toEqual({ ...NO_FILTER, favourites: true });

            stars()[0]!.click();
            expect(names()).toEqual(['Small']);
        });

        it('says how to get some if there are none', () => {
            list.show({ ...QUERY, filter: { ...NO_FILTER, favourites: true } });
            expect(query('footer [role="status"]').textContent).toContain(
                'No favourites yet. Switch off “Only favourites” and mark a ski area'
            );
        });
    });
});
