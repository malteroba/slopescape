// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DomSkiAreaMap } from '@/adapters/in/ui/dom-ski-area-map';
import type { GeoPoint } from '@/domain/shared/geo';
import { type SkiAreaListEntry, toListEntry } from '@/domain/ski-areas/ski-area-list';

const entry = (id: string, km: number, lon: number, lat: number): SkiAreaListEntry =>
    toListEntry({
        id,
        name: id,
        countryCode: 'AT',
        country: 'Austria',
        location: { lon, lat },
        statistics: { runLengthKm: { easy: km } },
    });

/** Accepts every drawing call. */
const drawing = new Proxy({}, { get: () => () => undefined, set: () => true });

describe('DomSkiAreaMap (FR-SEARCH-017)', () => {
    let container: HTMLElement;
    let selected: (string | undefined)[];
    let map: DomSkiAreaMap;
    let borders: Promise<GeoPoint[][]>;

    beforeEach(() => {
        borders = Promise.resolve([
            [
                { lon: 9.5, lat: 47 },
                { lon: 10.5, lat: 46 },
            ],
        ]);
        createMap();
    });

    const createMap = (): void => {
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(drawing as unknown as null);
        container = document.createElement('div');
        Object.defineProperties(container, { clientWidth: { value: 900 }, clientHeight: { value: 600 } });
        document.body.replaceChildren(container);
        selected = [];
        map = new DomSkiAreaMap(container, {
            tileUrl: '/api/v1/base-map/{z}/{x}/{y}.jpg',
            borders,
            reducedMotion: () => true,
            onSelect: (id) => selected.push(id),
        });
        map.showEntries([entry('Small', 25, 10.01, 46.5), entry('Large', 200, 10, 46.5), entry('Far', 90, 13, 47.5)]);
    };

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const labels = (): HTMLElement[] => Array.from(container.querySelectorAll<HTMLElement>('.map-label'));

    it('credits the map as EOX asks for, with links', () => {
        const attribution = container.querySelector('.leaflet-bottom.leaflet-right .leaflet-control-attribution')!;
        expect(attribution.textContent).toContain('Terrain Light { Data © OpenStreetMap contributors and others, Rendering © EOX }');
        expect(Array.from(attribution.querySelectorAll('a')).map((link) => link.getAttribute('href'))).toContain('https://maps.eox.at');
    });

    it('has its zoom buttons above the attribution, where neither details nor filters cover them', () => {
        const controls = Array.from(container.querySelector('.leaflet-bottom.leaflet-right')!.children);
        expect(controls.map((control) => control.classList[0])).toEqual(['leaflet-control-zoom', 'leaflet-control-attribution']);
    });

    it('loads its images from the backend', () => {
        expect(container.querySelector('img.leaflet-tile')!.getAttribute('src')).toMatch(/^\/api\/v1\/base-map\/\d+\/\d+\/\d+\.jpg$/);
    });

    it('draws the country borders between the images and the dots, out of the way of clicks', async () => {
        await borders;
        const pane = container.querySelector<HTMLElement>('.leaflet-borders-pane')!;
        expect(pane.style.zIndex).toBe('300');
        expect(pane.querySelector('canvas')!.style.pointerEvents).toBe('none');
    });

    it('works without the country borders', async () => {
        const logged = vi.spyOn(console, 'error').mockReturnValue();
        borders = Promise.reject(new Error('offline'));
        createMap();
        await vi.waitFor(() => expect(logged).toHaveBeenCalled());
        expect(container.querySelector('.leaflet-borders-pane')).toBeNull();
        expect(labels()).toHaveLength(2);
    });

    it('names the largest ski areas where names would overlap', () => {
        expect(labels().map((label) => label.getAttribute('aria-label'))).toEqual(['Large', 'Far']);
        expect(labels()[0]!.textContent).toBe('Large');
    });

    it('names a favourite rather than a larger ski area, as long as it is one (FR-FAV-007)', () => {
        const names = (): (string | null)[] => labels().map((label) => label.getAttribute('aria-label'));
        const [small, large] = [entry('Small', 5, 10.01, 46.5), entry('Large', 200, 10, 46.5)];
        map.showEntries([{ ...small, isFavourite: true }, large]);
        expect(names()).toEqual(['Small']);
        map.select('Large');
        expect(names()).toEqual(['Large']);
        map.select(undefined);
        map.showEntries([small, large]);
        expect(names()).toEqual(['Large']);
    });

    it('always names the selected ski area', () => {
        map.select('Small');
        const small = labels().find((label) => label.textContent.startsWith('Small'))!;
        expect(small.classList.contains('selected')).toBe(true);
        map.select(undefined);
        expect(labels().some((label) => label.textContent.startsWith('Small'))).toBe(false);
    });

    it('selects by label, with the mouse and the keyboard', () => {
        labels()[0]!.click();
        labels()[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(selected).toEqual(['Large', 'Far']);
    });

    it('takes the focus on a press without scrolling to the map', () => {
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
        expect(document.activeElement).toBe(container);
    });

    it('selects the dot near a click, or nothing on the empty map', () => {
        const click = (clientX: number, clientY: number): boolean =>
            container.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX, clientY }));
        // the first view is centred at 10° E, 46.5° N
        click(446, 303);
        click(100, 100);
        expect(selected).toEqual(['Large', undefined]);
    });

    it('does not count what lies below the search field and the tabs as visible', () => {
        map.showEntries([entry('North', 20, 10, 48.3)]);
        expect(map.anyVisible).toBe(true);
        map.setCovered({ top: 200, left: 0 });
        map.showEntries([entry('North', 20, 10, 48.8)]);
        expect(map.anyVisible).toBe(false);
        map.fitEntries();
        expect(map.anyVisible).toBe(true);
    });

    it('does not count what lies below details or filters as visible either', () => {
        map.showEntries([entry('West', 20, 9, 46.5)]);
        expect(map.anyVisible).toBe(true);
        map.setCovered({ top: 0, left: 405 });
        expect(map.anyVisible).toBe(false);
        map.fitEntries();
        expect(map.anyVisible).toBe(true);
    });

    it('moves to results elsewhere', () => {
        expect(map.anyVisible).toBe(true);
        map.showEntries([entry('Whistler', 338, -122.95, 50.1)]);
        expect(map.anyVisible).toBe(false);
        map.fitEntries();
        expect(map.anyVisible).toBe(true);
    });

    it('moves to most of the results if they are on several continents', () => {
        map.showEntries([entry('Whistler', 338, -122.95, 50.1), entry('Niseko', 50, 140.7, 42.86), entry('Rusutsu', 40, 140.6, 42.75)]);
        map.fitEntries();
        expect(labels().map((label) => label.getAttribute('aria-label'))).toEqual(['Niseko', 'Rusutsu']);
    });
});
