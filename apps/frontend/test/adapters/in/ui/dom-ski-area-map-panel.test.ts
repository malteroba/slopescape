// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DomSkiAreaMapPanel, NO_MAP, type SkiAreaMap } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListEntry, type SkiAreaListQuery, toListEntry } from '@/domain/ski-areas/ski-area-list';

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
    covered: { top: number; floating: number; left: number } | undefined;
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
    setCovered(covered: { top: number; floating: number; left: number }): void {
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
    let details: { right: number | undefined; coveredHeight: number };

    const setup = (): DomSkiAreaMapPanel => {
        const panel = new DomSkiAreaMapPanel(document, {
            details,
            createMap: (_container, onSelect) => {
                choose = onSelect;
                return createMap();
            },
        });
        document.body.replaceChildren(panel.element);
        return panel;
    };
    const status = (): HTMLElement => document.querySelector('.map-status')!;
    const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 1));

    beforeEach(() => {
        map = new FakeMap();
        createMap = async () => map;
        details = { right: undefined, coveredHeight: 0 };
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
        expect(map.calls).toEqual(['select undefined', 'show 2']);
        expect(map.covered).toEqual({ top: 0, floating: 0, left: 0 });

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

    it('reports the chosen ski area', async () => {
        const panel = setup();
        const chosen: (string | undefined)[] = [];
        panel.onChoose = (id) => chosen.push(id);
        panel.show(ENTRIES, QUERY);
        await settle();
        choose('b');
        choose(undefined);
        expect(chosen).toEqual(['b', undefined]);
    });

    it('highlights a ski area and moves the map to it if asked to', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        panel.select('a', false);
        await settle();
        expect(map.calls.at(-1)).toBe('select a');
        panel.select('b', true);
        await settle();
        expect(map.calls.slice(-2)).toEqual(['select b', 'reveal b']);
    });

    it('moves to a ski area chosen in the list once the map shows', async () => {
        const panel = setup();
        panel.select('b', true);
        panel.show(ENTRIES, QUERY);
        await settle();
        await settle();
        expect(map.calls).toEqual(['select b', 'show 2', 'reveal b']);

        panel.hide();
        panel.select('a', true);
        await settle();
        expect(map.calls.at(-1)).toBe('select a');
        panel.show(ENTRIES, QUERY);
        await settle();
        expect(map.calls.at(-1)).toBe('reveal a');
    });

    it('tells the map how far the details lie over it', async () => {
        const panel = setup();
        panel.show(ENTRIES, QUERY);
        await settle();
        const canvas = document.querySelector('.map-canvas')!;
        vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => new DOMRect(400, 0, 1000, 500));
        details.right = 764;
        panel.show(ENTRIES, QUERY);
        expect(map.covered!.left).toBe(364);

        // beside the map, at its left
        details.right = 384;
        panel.show(ENTRIES, QUERY);
        expect(map.covered!.left).toBe(0);

        panel.floatingHeight = () => 44;
        panel.show(ENTRIES, QUERY);
        expect(map.covered!.floating).toBe(44);
    });
});
