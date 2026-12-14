// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { faClockRotateLeft, faLocationDot } from '@fortawesome/free-solid-svg-icons';
import { DomSkiAreaSearchBox } from '@/adapters/in/ui/dom-ski-area-search-box';
import type { SkiArea } from '@/domain/ski-area';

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
    selected: SkiArea[];
    type(text: string): Promise<void>;
    key(key: string): void;
    box: DomSkiAreaSearchBox;
}

const setup = (
    execute: (query: string, signal?: AbortSignal) => Promise<SkiArea[]> = async () => AREAS,
    recent: SkiArea[] = [],
    nameInField = true
): Harness => {
    const root = document.createElement('div');
    root.id = 'search';
    document.body.replaceChildren(root);
    const queries: string[] = [];
    const selected: SkiArea[] = [];
    const box = new DomSkiAreaSearchBox(
        root,
        {
            execute: async (query, signal) => {
                queries.push(query);
                return execute(query, signal);
            },
        },
        (chosen) => selected.push(chosen),
        { debounceMs: 100, recent: { execute: () => recent }, nameInField: () => nameInField }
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
        expect(input.previousElementSibling!.getAttribute('class')).toBe('icon search-icon');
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
        expect(input.value).toBe('Damüls (Vorarlberg, Austria)');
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

    it('shows a text from outside and drops pending suggestions', async () => {
        let resolve: (areas: SkiArea[]) => void = () => undefined;
        const { box, input, list, message, type } = setup(() => new Promise((r) => (resolve = r)));
        await type('dam');

        box.showText('Damüls (Vorarlberg, Austria)');
        resolve(AREAS);
        await vi.runAllTimersAsync();

        expect(input.value).toBe('Damüls (Vorarlberg, Austria)');
        expect(list.hidden).toBe(true);
        expect(message.hidden).toBe(true);
    });

    it('clears the field for a new search when it gets the focus', async () => {
        const { box, input, list, type } = setup();
        box.showText('Damüls (Vorarlberg, Austria)');
        await type('dam');

        input.dispatchEvent(new Event('blur'));
        input.dispatchEvent(new Event('focus'));

        expect(input.value).toBe('');
        expect(list.hidden).toBe(true);
    });

    it('shows the current ski area again when left without choosing one', async () => {
        const { box, input, type } = setup();
        box.showText('Damüls (Vorarlberg, Austria)');
        input.dispatchEvent(new Event('focus'));
        await type('mel');

        input.dispatchEvent(new Event('blur'));

        expect(input.value).toBe('Damüls (Vorarlberg, Austria)');
    });

    it('keeps a chosen ski area in the field', async () => {
        const { input, key, type } = setup();
        input.dispatchEvent(new Event('focus'));
        await type('dam');
        key('ArrowDown');
        key('Enter');

        input.dispatchEvent(new Event('blur'));

        expect(input.value).toBe('Damüls (Vorarlberg, Austria)');
    });

    it('leaves the field empty where the ski-area card names the shown ski area (FR-SEARCH-013)', async () => {
        const { box, input, key, type, selected } = setup(undefined, [], false);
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
            expect(list.classList.contains('recent')).toBe(true);
            expect(list.querySelector('.search-heading')!.textContent).toBe('Recently viewed');
            expect(optionTexts(list)).toEqual(['ObertauernVorarlberg, Austria', 'DamülsVorarlberg, Austria']);
            expect(iconsOf(list)).toEqual(['clock-rotate-left', 'clock-rotate-left']);
        });

        it('lists them again while the search text is too short, and search results otherwise', async () => {
            const { input, list, type } = setup(undefined, RECENT);
            input.dispatchEvent(new Event('focus'));

            await type('dam');
            expect(list.classList.contains('recent')).toBe(false);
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
});
