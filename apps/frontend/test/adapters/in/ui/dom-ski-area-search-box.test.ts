// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { faClockRotateLeft, faLocationDot } from '@fortawesome/free-solid-svg-icons';
import { DomSkiAreaSearchBox, type SkiAreaSearchBoxOptions } from '@/adapters/in/ui/dom-ski-area-search-box';
import type { PinIcon } from '@/domain/feature-info/labels';
import type { MapSearchEntry } from '@/domain/map-search/map-search';
import { searchText } from '@/domain/map-search/text-match';
import type { FavouriteSkiArea } from '@/domain/ski-areas/favourites';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import { fakeFavourites } from '~/fakes/fake-favourites';

const area = (id: string, name: string): SkiArea => ({
    id,
    name,
    countryCode: 'AT',
    country: 'Austria',
    region: 'Vorarlberg',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
});

const AREAS = [area('a', 'Damüls'), area('b', 'Damüls-Mellau')];

interface Harness {
    input: HTMLInputElement;
    list: HTMLUListElement;
    message: HTMLElement;
    queries: string[];
    selected: FavouriteSkiArea[];
    type(text: string): Promise<void>;
    key(key: string): void;
    box: DomSkiAreaSearchBox;
}

const setup = (
    execute: (query: string, signal?: AbortSignal) => Promise<SkiArea[]> = async () => AREAS,
    recent: SkiArea[] = [],
    map?: SkiAreaSearchBoxOptions['map'],
    favourites: FavouriteSkiArea[] = []
): Harness => {
    const root = document.createElement('div');
    root.id = 'search';
    document.body.replaceChildren(root);
    const queries: string[] = [];
    const selected: FavouriteSkiArea[] = [];
    const box = new DomSkiAreaSearchBox(
        root,
        {
            execute: async (query, signal) => {
                queries.push(query);
                return execute(query, signal);
            },
        },
        (chosen) => selected.push(chosen),
        { debounceMs: 100, recent: { execute: () => recent }, favourites: fakeFavourites(...favourites), ...(map && { map }) }
    );
    box.start();
    const input = root.querySelector('input')!;
    return {
        box,
        input,
        list: root.querySelector('ul')!,
        message: root.querySelector<HTMLElement>('.search-message')!,
        queries,
        selected,
        type: async (text) => {
            input.value = text;
            input.dispatchEvent(new Event('input'));
            await vi.advanceTimersByTimeAsync(100);
        },
        key: (key) => input.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true })),
    };
};

/** Names of the option icons, recognised by their path. */
const iconsOf = (list: HTMLElement): string[] =>
    Array.from(list.querySelectorAll('[role="option"] .option-icon path'), (path) =>
        path.getAttribute('d') === faLocationDot.icon[4]
            ? 'location-dot'
            : path.getAttribute('d') === faClockRotateLeft.icon[4]
              ? 'clock-rotate-left'
              : '?'
    );

const optionTexts = (list: HTMLElement): string[] => Array.from(list.querySelectorAll('[role="option"]'), (o) => o.textContent ?? '');

describe('DomSkiAreaSearchBox', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('renders an ARIA combobox', () => {
        const { input, list } = setup();

        expect(input.getAttribute('role')).toBe('combobox');
        expect(input.getAttribute('aria-controls')).toBe(list.id);
        expect(list.getAttribute('role')).toBe('listbox');
        expect(list.hidden).toBe(true);
        expect(input.previousElementSibling).toBeNull();
    });

    it('debounces the input and shows the suggestions', async () => {
        const { input, list, queries, type } = setup();
        input.value = 'da';
        input.dispatchEvent(new Event('input'));
        await vi.advanceTimersByTimeAsync(50);
        await type('dam');

        expect(queries).toEqual(['dam']);
        expect(list.hidden).toBe(false);
        expect(input.getAttribute('aria-expanded')).toBe('true');
        expect(optionTexts(list)).toEqual(['DamülsVorarlberg, Austria', 'Damüls-MellauVorarlberg, Austria']);
        expect(iconsOf(list)).toEqual(['location-dot', 'location-dot']);
    });

    it('does not search for less than two characters', async () => {
        const { queries, list, type } = setup();
        await type(' d ');

        expect(queries).toEqual([]);
        expect(list.hidden).toBe(true);
    });

    it('selects with the keyboard', async () => {
        const { input, list, selected, type, key } = setup();
        await type('dam');
        key('ArrowDown');
        key('ArrowDown');
        key('ArrowDown');

        expect(input.getAttribute('aria-activedescendant')).toBe(`${list.id}-0`);

        key('Enter');

        expect(selected.map((a) => a.id)).toEqual(['a']);
        expect(input.value).toBe('');
        expect(list.hidden).toBe(true);
    });

    it('selects with the mouse', async () => {
        const { list, selected, type } = setup();
        await type('dam');
        list.querySelectorAll<HTMLElement>('[role="option"] .location')[1]!.click();

        expect(selected.map((a) => a.id)).toEqual(['b']);
    });

    it('closes with Escape and clears with a second Escape', async () => {
        const { input, list, type, key } = setup();
        await type('dam');
        key('Escape');

        expect(list.hidden).toBe(true);
        expect(input.value).toBe('dam');

        key('Escape');

        expect(input.value).toBe('');
    });

    it('ignores responses of outdated queries', async () => {
        const resolvers: ((items: SkiArea[]) => void)[] = [];
        const { list, type } = setup(async () => new Promise((resolve) => resolvers.push(resolve)));
        await type('dam');
        await type('lech');
        resolvers[1]!([area('c', 'Lech')]);
        resolvers[0]!(AREAS);
        await vi.advanceTimersByTimeAsync(0);

        expect(optionTexts(list)).toEqual(['LechVorarlberg, Austria']);
    });

    it('shows a hint for no results and errors', async () => {
        let fail = false;
        const { message, type } = setup(async () => {
            if (fail) throw new Error('Search unavailable');
            return [];
        });
        await type('xyz');

        expect(message.hidden).toBe(false);
        expect(message.textContent).toBe('No ski areas found');

        fail = true;
        await type('xyzz');

        expect(message.textContent).toBe('Search unavailable');
    });

    it('drops pending suggestions when a ski area is shown from outside', async () => {
        let resolve: (areas: SkiArea[]) => void = () => undefined;
        const { box, input, list, message, type } = setup(() => new Promise((r) => (resolve = r)));
        await type('dam');

        box.showSkiArea(AREAS[0]);
        resolve(AREAS);
        await vi.runAllTimersAsync();

        expect(input.value).toBe('');
        expect(list.hidden).toBe(true);
        expect(message.hidden).toBe(true);
    });

    it('clears the field for a new search when it gets the focus', async () => {
        const { input, list, type } = setup();
        await type('dam');

        input.dispatchEvent(new Event('blur'));
        input.dispatchEvent(new Event('focus'));

        expect(input.value).toBe('');
        expect(list.hidden).toBe(true);
    });

    it('leaves the field empty where the ski-area card names the shown ski area (FR-SEARCH-013)', async () => {
        const { box, input, key, type, selected } = setup();
        box.showSkiArea(AREAS[0]!);
        expect(input.value).toBe('');

        input.dispatchEvent(new Event('focus'));
        await type('dam');
        key('ArrowDown');
        key('Enter');
        input.dispatchEvent(new Event('blur'));

        expect(selected).toHaveLength(1);
        expect(input.value).toBe('');
    });

    describe('recently viewed ski areas (FR-SEARCH-011)', () => {
        const RECENT = [area('c', 'Obertauern'), area('a', 'Damüls')];

        it('lists them under a heading when the field gets the focus', () => {
            const { input, list } = setup(undefined, RECENT);

            input.dispatchEvent(new Event('focus'));

            expect(list.hidden).toBe(false);
            expect(list.querySelector('.search-heading')!.textContent).toBe('Recently viewed');
            expect(optionTexts(list)).toEqual(['ObertauernVorarlberg, Austria', 'DamülsVorarlberg, Austria']);
            expect(iconsOf(list)).toEqual(['clock-rotate-left', 'clock-rotate-left']);
        });

        it('lists them again while the search text is too short, and search results otherwise', async () => {
            const { input, list, type } = setup(undefined, RECENT);
            input.dispatchEvent(new Event('focus'));

            await type('dam');
            expect(list.querySelector('.search-heading')).toBeNull();
            expect(optionTexts(list)).toEqual(['DamülsVorarlberg, Austria', 'Damüls-MellauVorarlberg, Austria']);

            await type('d');
            expect(optionTexts(list)).toEqual(['ObertauernVorarlberg, Austria', 'DamülsVorarlberg, Austria']);
        });

        it('selects one with the keyboard', () => {
            const { input, key, selected } = setup(undefined, RECENT);
            input.dispatchEvent(new Event('focus'));

            key('ArrowDown');
            key('Enter');

            expect(selected.map((chosen) => chosen.id)).toEqual(['c']);
        });

        it('leaves out the shown ski area', () => {
            const { box, input, list } = setup(undefined, RECENT);
            box.showSkiArea(RECENT[0]);

            input.dispatchEvent(new Event('focus'));

            expect(optionTexts(list)).toEqual(['DamülsVorarlberg, Austria']);
        });

        it('leaves out a ski area chosen in the search', async () => {
            const { input, key, list, type } = setup(undefined, RECENT);
            await type('dam');
            key('ArrowDown');
            key('Enter');

            input.dispatchEvent(new Event('focus'));

            expect(optionTexts(list)).toEqual(['ObertauernVorarlberg, Austria']);
        });

        it('lists at most five', () => {
            const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => area(id, id));
            const { input, list } = setup(undefined, many);

            input.dispatchEvent(new Event('focus'));

            expect(list.querySelectorAll('[role="option"]')).toHaveLength(5);
        });

        it('shows nothing without recent ski areas', () => {
            const { input, list } = setup();

            input.dispatchEvent(new Event('focus'));

            expect(list.hidden).toBe(true);
            expect(list.querySelector('.search-heading')).toBeNull();
        });
    });

    describe('results in the shown region (FR-SEARCH-021/022)', () => {
        const entry = (title: string, icon: PinIcon, subtitle = '', color?: number): MapSearchEntry => ({
            title,
            subtitle,
            icon,
            ...(color !== undefined && { color }),
            found: { kind: 'landmark', label: { id: title, kind: 'peak', title, position: { x: 0, y: 0, z: 0 }, priority: 0 } },
            name: searchText(title),
            category: searchText(''),
        });
        const HUT = entry('Damülser Hütte', 'hut', 'Mountain hut', 0xa0522d);
        const RUN = entry('5 Damülser Abfahrt', 'run');

        const setupMap = (
            places: (query: string) => MapSearchEntry[],
            areas: () => Promise<SkiArea[]> = async () => AREAS
        ): Harness & { chosen: MapSearchEntry[]; more: () => void } => {
            let onMore: (() => void) | undefined;
            const chosen: MapSearchEntry[] = [];
            const harness = setup(areas, [area('c', 'Obertauern')], {
                search: {
                    execute: (query, listener) => {
                        onMore = listener;
                        return places(query);
                    },
                },
                onSelect: (chosenEntry) => chosen.push(chosenEntry),
            });
            harness.box.showSkiArea(AREAS[0]);
            return { ...harness, chosen, more: () => onMore?.() };
        };
        const rows = (list: HTMLElement): string[] => Array.from(list.children, (row) => row.textContent ?? '');

        it('lists them above the ski areas, with the pin of their category', async () => {
            const { list, type } = setupMap(() => [HUT, RUN]);
            await type('dam');

            expect(rows(list)).toEqual([
                'In Damüls',
                'Damülser HütteMountain hut',
                '5 Damülser Abfahrt',
                'Ski areas',
                'DamülsVorarlberg, Austria',
                'Damüls-MellauVorarlberg, Austria',
            ]);
            expect(Array.from(list.querySelectorAll('.option-pin'), (pin) => pin.className)).toEqual([
                'option-pin pin-hut',
                'option-pin pin-run',
            ]);
            expect(list.querySelector<HTMLElement>('.pin-hut')!.style.background).toBe('#a0522d');
            expect(iconsOf(list)).toEqual(['location-dot', 'location-dot']);
        });

        it('says what can be searched only while a ski area is shown', () => {
            const { box, input } = setupMap(() => []);
            expect(input.placeholder).toBe('Search runs, lifts, places…');
            box.showSkiArea(undefined);
            expect(input.placeholder).toBe('Search ski area…');
        });

        it('selects one of them, and a ski area below them', async () => {
            const { chosen, input, key, selected, type } = setupMap(() => [HUT]);
            await type('dam');
            key('ArrowDown');
            key('Enter');
            expect(chosen).toEqual([HUT]);
            expect(selected).toEqual([]);
            expect(input.value).toBe('');

            await type('dam');
            key('ArrowDown');
            key('ArrowDown');
            key('Enter');
            expect(selected.map(({ id }) => id)).toEqual(['a']);
        });

        it('finds a run by a single digit, else lists the recent ski areas', async () => {
            const { list, queries, type } = setupMap((query) => (query === '5' ? [RUN] : []));
            await type('5');
            expect(rows(list)).toEqual(['In Damüls', '5 Damülser Abfahrt']);
            expect(queries).toEqual([]);

            await type('6');
            expect(rows(list).slice(0, 2)).toEqual(['Recently viewed', 'ObertauernVorarlberg, Austria']);
        });

        it('adds what can be found later and keeps the chosen row', async () => {
            let ready = [RUN];
            const { input, key, list, more, type } = setupMap(() => ready);
            await type('dam');
            key('ArrowDown');

            ready = [HUT, RUN];
            more();

            expect(rows(list).slice(1, 3)).toEqual(['Damülser HütteMountain hut', '5 Damülser Abfahrt']);
            expect(input.getAttribute('aria-activedescendant')).toBe(`${list.id}-1`);

            input.dispatchEvent(new Event('blur'));
            more();
            expect(list.hidden).toBe(true);
        });

        it('shows them although the search for ski areas fails, and a hint when there is nothing at all', async () => {
            let places = [HUT];
            const { list, message, type } = setupMap(
                () => places,
                async () => {
                    throw new Error('Search unavailable');
                }
            );
            await type('dam');
            expect(rows(list)).toEqual(['In Damüls', 'Damülser HütteMountain hut']);
            expect(message.hidden).toBe(true);

            places = [];
            await type('damx');
            expect(list.hidden).toBe(true);
            expect(message.textContent).toBe('Search unavailable');
        });
    });

    describe('favourites (FR-FAV-004)', () => {
        /** Captions and names in their order. */
        const rows = (list: HTMLElement): string[] => Array.from(list.children, (row) => (row.querySelector('.name') ?? row).textContent!);
        const run = { kind: 'run', title: 'Damülser Abfahrt', subtitle: '', icon: 'run' } as unknown as MapSearchEntry;
        const map = (entries: MapSearchEntry[]): NonNullable<SkiAreaSearchBoxOptions['map']> => ({
            search: { execute: (query) => (query === '' ? [] : entries) },
            onSelect: () => undefined,
        });

        it('are listed below the recent ski areas, each ski area once and without the shown one', () => {
            const recent = [area('x', 'Shown'), area('r', 'Recent'), area('s', 'Starred')];
            const favourites = [area('z', 'Zauchensee'), area('s', 'Starred'), area('x', 'Shown'), area('l', 'Lech')];
            const { box, input, list } = setup(undefined, recent, undefined, favourites);
            box.showSkiArea(recent[0]);
            input.dispatchEvent(new Event('focus'));

            expect(rows(list)).toEqual(['Recently viewed', 'Recent', 'Starred', 'Favourites', 'Lech', 'Zauchensee']);
            expect(list.querySelectorAll('.option-icon.favourite')).toHaveLength(3);
        });

        it('are explained below the recent ski areas as long as there are none (FR-FAV-006)', () => {
            const { input, list } = setup(undefined, [area('r', 'Recent')]);
            input.dispatchEvent(new Event('focus'));
            expect(list.querySelector('.favourites-placeholder')!.textContent).toContain('You then find it here and in the menu.');
            expect(list.querySelectorAll('[role="option"]')).toHaveLength(1);
        });

        it('are not explained if there are some, or without anything else to list', () => {
            const starred = setup(undefined, [area('s', 'Starred')], undefined, [area('s', 'Starred')]);
            starred.input.dispatchEvent(new Event('focus'));
            expect(starred.list.querySelector('.favourites-placeholder')).toBeNull();

            const empty = setup();
            empty.input.dispatchEvent(new Event('focus'));
            expect(empty.list.hidden).toBe(true);
            expect(empty.list.querySelector('.favourites-placeholder')).toBeNull();
        });

        it('are found above the results in the region, and not again among the ski areas', async () => {
            const { box, list, type } = setup(undefined, [], map([run]), [area('b', 'Damüls-Mellau'), area('l', 'Lech')]);
            box.showSkiArea(area('x', 'Warth'));
            await type('dam');

            expect(rows(list)).toEqual(['Favourites', 'Damüls-Mellau', 'In Warth', 'Damülser Abfahrt', 'Ski areas', 'Damüls']);
        });

        it('push down the results in the region by three at most', async () => {
            const favourites = ['1', '2', '3', '4'].map((id) => area(id, `Damüls ${id}`));
            const { list, type } = setup(async () => [], [], map([run]), favourites);
            await type('dam');
            expect(rows(list).slice(0, 5)).toEqual(['Favourites', 'Damüls 1', 'Damüls 2', 'Damüls 3', 'On the map']);
        });

        it('are selected like any ski area', async () => {
            const { selected, type, key } = setup(async () => [], [], undefined, [area('l', 'Lech')]);
            await type('lec');
            key('ArrowDown');
            key('Enter');
            expect(selected.map(({ id }) => id)).toEqual(['l']);
        });
    });
});
