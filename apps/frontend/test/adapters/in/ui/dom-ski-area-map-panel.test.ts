// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomSkiAreaMapPanel, NO_MAP, type SkiAreaMap } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { DomFavouriteStar } from '@/adapters/out/dom/favourite-button';
import type { FavouriteSkiAreas } from '@/application/services/favourite-ski-areas';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListEntry, type SkiAreaListQuery, toListEntry } from '@/domain/ski-areas/ski-area-list';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { fakeFavourites } from '~/fakes/fake-favourites';
import { FakeSnowPanel } from '~/fakes/fake-snow-panel';
import { FakeWeatherPanel } from '~/fakes/fake-weather-panel';

const QUERY: SkiAreaListQuery = { tab: 'map', filter: NO_FILTER, sort: DEFAULT_SORT };
const entry = (id: string): SkiAreaListEntry =>
    toListEntry({
        id,
        name: `Area ${id}`,
        countryCode: 'AT',
        country: 'Austria',
        location: { lon: 11, lat: 47 },
        liftCount: 3,
        statistics: { runLengthKm: { easy: 12 }, minElevationM: 1000, maxElevationM: 2000 },
    });
const ENTRIES = [entry('a'), entry('b')];

class FakeMap implements SkiAreaMap {
    anyVisible = true;
    covered: { top: number; left: number } | undefined;
    readonly calls: string[] = [];
    showEntries(entries: readonly SkiAreaListEntry[]): void {
        this.calls.push(`show ${entries.length}`);
    }
    select(id: string | undefined): void {
        this.calls.push(`select ${id}`);
    }
    fitEntries(): void {
        this.calls.push('fit');
    }
    setCovered(covered: { top: number; left: number }): void {
        this.covered = covered;
    }
    reveal(id: string): void {
        this.calls.push(`reveal ${id}`);
    }
    resize(): void {
        this.calls.push('resize');
    }
}

describe('DomSkiAreaMapPanel (FR-SEARCH-017)', () => {
    let map: FakeMap;
    let createMap: () => Promise<SkiAreaMap>;
    let choose: (id: string | undefined) => void;
    let opened: string[];
    let compact: boolean;
    let snow: FakeSnowPanel;
    let weather: FakeWeatherPanel;
    let favourites: FavouriteSkiAreas;

    const setup = (): DomSkiAreaMapPanel => {
        const panel = new DomSkiAreaMapPanel(document, {
            colors: DEFAULT_RENDERING_STYLE.runs.colors,
            units: 'metric',
            compactLayout: { matches: compact, addEventListener: () => undefined },
            createMap: (_container, onSelect) => {
                choose = onSelect;
                return createMap();
            },
            onOpen: ({ id }) => opened.push(id),
            snow,
            weather,
            favourite: new DomFavouriteStar(document, favourites),
        });
        document.body.replaceChildren(panel.element);
        return panel;
    };
    const card = (): HTMLElement => document.querySelector('.ski-area-card')!;
    const status = (): HTMLElement => document.querySelector('.map-status')!;
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1));

    beforeEach(() => {
        map = new FakeMap();
        createMap = async () => map;
        opened = [];
        compact = false;
        snow = new FakeSnowPanel();
        weather = new FakeWeatherPanel();
        favourites = fakeFavourites();
    });

    it('loads the map once, when it is first shown', async () => {
        const create = vi.fn(async () => map);
        createMap = create;
        const panel = setup();
        expect(create).not.toHaveBeenCalled();

        panel.show(undefined, QUERY);
        expect(status().textContent).toBe('Loading map…');
        panel.show(ENTRIES, QUERY);
        await settle();
        expect(status().hidden).toBe(true);
        expect(map.calls).toEqual(['show 2']);
        expect(map.covered).toEqual({ top: 0, left: 0 });

        panel.hide();
        panel.show(ENTRIES, QUERY);
        expect(create).toHaveBeenCalledTimes(1);
        expect(map.calls).toContain('resize');
    });

    it('tries again after a failure', async () => {
        vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
        createMap = () => Promise.reject(new Error('offline'));
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        expect(status().textContent).toBe(NO_MAP);

        createMap = async () => map;
        panel.show(ENTRIES, QUERY);
        await settle();
        expect(status().hidden).toBe(true);
    });

    it('says so when nothing matches or the ski areas could not be loaded', async () => {
        const panel = setup();
        panel.show([], QUERY);
        await settle();
        expect(status().textContent).toBe('No ski area matches');
        panel.show(undefined, QUERY, 'not ready yet');
        expect(status().textContent).toBe('not ready yet');
    });

    it('moves to the results of another country', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        expect(map.calls).not.toContain('fit');
        panel.show(ENTRIES, { ...QUERY, filter: { ...NO_FILTER, countries: ['AT'] } });
        expect(map.calls.at(-1)).toBe('fit');
    });

    it('shows the chosen ski area with a button to the 3D view', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        choose('b');
        await settle();

        expect(card().hidden).toBe(false);
        expect(card().querySelector('h2')!.textContent).toBe('Area b');
        expect(map.calls.slice(-2)).toEqual(['select b', 'reveal b']);
        expect(card().contains(weather.element)).toBe(true);
        expect(weather.shown).toEqual(['b']);
        expect(card().contains(snow.element)).toBe(true);
        expect(snow.shown).toEqual(['b']);
        const open = card().querySelector<HTMLAnchorElement>('.map-open')!;
        expect(open.getAttribute('href')).toBe('?skiArea=b');
        open.click();
        expect(opened).toEqual(['b']);

        card().querySelector<HTMLButtonElement>('.card-close')!.click();
        expect(card().hidden).toBe(true);
        expect(map.calls.at(-1)).toBe('select undefined');
    });

    it('shows elevation and runs as sections and the website in the header', async () => {
        const panel = setup();
        const { area, ...rest } = ENTRIES[0]!;
        panel.show([{ ...rest, area: { ...area, website: 'https://www.area-a.at/' } }], QUERY);
        await settle();
        choose('a');

        expect(Array.from(card().querySelectorAll('h3')).map((heading) => heading.textContent)).toEqual([
            'Elevation1,000 m – 2,000 m',
            'Runs',
        ]);
        expect(card().querySelector('.card-subtitle')!.textContent).toBe('Austria · area-a.at');
        expect(card().querySelector('dl')).toBeNull();
    });

    it('tells the map how far details and filters lie over it', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        const canvas = document.querySelector('.map-canvas')!;
        vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 1000, 500));
        const cardBox = vi.spyOn(card(), 'getBoundingClientRect').mockImplementation(() => new DOMRect(12, 0, 352, 500));
        choose('a');
        await settle();
        expect(map.covered!.left).toBe(364);

        // beside the map, at its left
        cardBox.mockImplementation(() => new DOMRect(-400, 0, 384, 500));
        panel.show(ENTRIES, QUERY);
        expect(map.covered!.left).toBe(0);

        choose(undefined);
        panel.filtersRight = () => 370;
        panel.show(ENTRIES, QUERY);
        expect(map.covered!.left).toBe(370);
    });

    it('closes the details when a filter removes the ski area, and keeps them otherwise', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        choose('b');
        panel.show([ENTRIES[1]!], QUERY);
        expect(card().hidden).toBe(false);
        panel.show([ENTRIES[0]!], QUERY);
        expect(card().hidden).toBe(true);
    });

    it('shows the details in the bottom sheet on phones, first in the peek', async () => {
        compact = true;
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        choose('a');
        await settle();

        const sheet = document.querySelector<HTMLElement>('.bottom-sheet')!;
        expect(sheet.contains(card())).toBe(true);
        expect(sheet.hidden).toBe(false);
        expect(sheet.getAttribute('data-state')).toBe('peek');
    });

    it('shows the figures in the chosen units', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        choose('a');
        panel.setUnits('imperial');
        expect(card().textContent).toContain('7.5 mi');
        expect([snow.units, weather.units]).toEqual(['imperial', 'imperial']);
    });

    it('has a star in the details that makes the ski area a favourite (FR-FAV-002)', async () => {
        setup().show(ENTRIES, QUERY);
        await settle();
        choose('b');
        const star = card().querySelector<HTMLButtonElement>('header .favourite-button')!;
        expect(star.getAttribute('aria-pressed')).toBe('false');
        star.click();
        expect(favourites.has('b')).toBe(true);
        expect(star.getAttribute('aria-pressed')).toBe('true');
    });
});
