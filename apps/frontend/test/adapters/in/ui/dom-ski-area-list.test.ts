// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    let mapShows: string[][];
    let compact: boolean;
    let chooseOnMap: (id: string | undefined) => void;
    let layoutChanged: () => void;

    beforeEach(() => {
        vi.useFakeTimers();
        element = document.createElement('main');
        element.hidden = true;
        document.body.replaceChildren(element);
        selected = [];
        favourites = fakeFavourites();
        saved = [];
        wide = { matches: false, addEventListener: (_type, listener) => void (layoutChanged = listener) };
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
        list = new DomSkiAreaList(element, {
            map: new DomSkiAreaMapPanel(document, {
                colors: DEFAULT_RENDERING_STYLE.runs.colors,
                units: 'metric',
                compactLayout: wide as unknown as MediaQueryList,
                createMap: async (_container, onSelect) => {
                    chooseOnMap = onSelect;
                    return map;
                },
                onOpen: () => undefined,
                snow: new FakeSnowPanel(),
                weather: new FakeWeatherPanel(),
                favourite: new DomFavouriteStar(document, favourites),
            }),
            favourites,
            colors: DEFAULT_RENDERING_STYLE.runs.colors,
            units: 'metric',
            wideLayout: wide as unknown as MediaQueryList,
            compactLayout: {
                get matches() {
                    return compact;
                },
                addEventListener: () => undefined,
            },
            onSelect: (chosen) => selected.push(chosen.id),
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
        const cells = Array.from(query('tbody tr').children).map((cell) => cell.textContent);
        expect(cells).toEqual(['LargeTyrol, Austria', '120.0 km40 lifts', '1000 – 2000 m', '73 %', '']);
        expect(element.querySelector('tbody tr:last-child .list-runs')!.textContent).toBe('unknown');
        expect(query('.list-snow .snowflakes').getAttribute('aria-label')).toBe('3 of 5 snowflakes');
        expect(element.querySelector('tbody tr:last-child .list-snow')!.textContent).toBe('–');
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

        choose('Add country', 'CH');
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
        choose('Add country', 'CH');
        expect(names()).toEqual(['Swiss', 'Unknown']);
        expect(button('Filters').textContent).toBe('Filters (1)');

        query<HTMLButtonElement>('[aria-label="Remove Switzerland"]').click();
        expect(names()).toHaveLength(4);
    });

    it('filters by the character of the slopes', () => {
        showAll();
        button('Challenging').click();
        expect(names()).toEqual([]);
        button('All').click();
        expect(names()).toHaveLength(4);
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

    it('applies a preset and takes it back', () => {
        showAll();
        button('Large, 100+ km').click();
        expect(names()).toEqual(['Large']);
        expect(button('Large, 100+ km').getAttribute('aria-pressed')).toBe('true');
        button('Large, 100+ km').click();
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
        list.show({ tab: 'list', filter: { ...NO_FILTER, text: 's', slopes: 'easy', countries: ['AT'] }, sort: DEFAULT_SORT });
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
        button('For beginners').click();
        choose('Sort by', 'lifts descending');
        expect(saved).toEqual([]);
        vi.runAllTimers();
        expect(saved).toHaveLength(1);
        expect(saved[0]!.sort).toEqual({ key: 'lifts', descending: true });
    });

    it('keeps pending filters before opening a ski area, and drops them when left otherwise', () => {
        showAll();
        button('For beginners').click();
        query('tbody tr').click();
        expect(saved).toHaveLength(1);
        expect(selected).toEqual(['id-Large']);

        button('For beginners').click();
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
        expect(button('Large, 50+ mi')).toBeDefined();
    });

    it('opens the filters as a dialog, on wide screens they stay open', () => {
        showAll();
        const dialog = query<HTMLDialogElement>('dialog');
        expect(dialog.open).toBe(false);
        button('Filters').click();
        expect(dialog.open).toBe(true);
        button('Show 4 ski areas').click();
        expect(dialog.open).toBe(false);

        wide.matches = true;
        layoutChanged();
        expect(dialog.open).toBe(true);
        dialog.click();
        list.hide();
        expect(dialog.open).toBe(true);
    });

    it('counts the results in the header of the filters too, once there are any', () => {
        const count = query('.filter-sheet header .filter-sheet-count');
        expect(count.textContent).toBe('');

        showAll();
        expect(count.textContent).toBe('4 ski areas');

        choose('Add country', 'CH');
        expect(count.textContent).toBe('2 ski areas');
    });

    describe('filters over the map (FR-SEARCH-015)', () => {
        const dialog = (): HTMLDialogElement => query<HTMLDialogElement>('dialog');
        const openMap = async (): Promise<void> => {
            showAll();
            button('Map').click();
            await vi.advanceTimersByTimeAsync(1000);
        };

        it('leave the map usable and close with the button, Escape or another tab', async () => {
            await openMap();
            const showModal = vi.spyOn(dialog(), 'showModal');
            for (const close of [
                () => button('Filters').click(),
                () => dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
                () => button('List').click(),
            ]) {
                button('Filters').click();
                expect(dialog().open).toBe(true);
                expect(dialog().classList.contains('over-map')).toBe(true);
                close();
                expect(dialog().open).toBe(false);
            }
            expect(showModal).not.toHaveBeenCalled();
        });

        it('make room for the details of a ski area chosen on the map', async () => {
            await openMap();
            button('Filters').click();
            chooseOnMap(undefined);
            expect(dialog().open).toBe(true);
            chooseOnMap('id-Large');
            expect(dialog().open).toBe(false);
            expect(query('.ski-area-card').hidden).toBe(false);
        });

        it('take the place of the details, also on wide screens', async () => {
            await openMap();
            const card = query('.ski-area-card');
            chooseOnMap('id-Large');
            button('Filters').click();
            expect(card.hidden).toBe(true);
            expect(dialog().open).toBe(true);
            button('Filters').click();
            expect(dialog().open).toBe(false);

            wide.matches = true;
            layoutChanged();
            chooseOnMap('id-Large');
            expect(card.hidden).toBe(false);
            button('Filters').click();
            expect(card.hidden).toBe(true);
            expect(dialog().open).toBe(true);
        });

        it('stay a modal dialog on phones and in the list', async () => {
            compact = true;
            await openMap();
            button('Filters').click();
            expect(dialog().classList.contains('over-map')).toBe(false);
            dialog().close();

            compact = false;
            button('List').click();
            button('Filters').click();
            expect(dialog().classList.contains('over-map')).toBe(false);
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
