import { describe, expect, it } from 'vitest';
import { type BrowserWindow, UrlRegionSelector, parseBBoxParam } from '@/adapters/in/url/url-region-selector';
import type { BBox } from '@/domain/shared/geo';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';

const area = (id: string): SkiArea => ({
    id,
    name: id,
    countryCode: 'AT',
    country: 'Austria',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
});

interface Harness {
    selector: UrlRegionSelector;
    opened: string[];
    selected: BBox[];
    /** How often the list of ski areas was shown. */
    lists: number;
    pushed: string[];
    replaced: string[];
    href(): string;
    navigate(url: string): Promise<void>;
}

interface Options {
    /** Not in the catalog any more: opening them fails and forgets them. */
    unknownIds?: string[];
    /** Opening them fails, but they stay remembered. */
    unreachableIds?: string[];
    /** Most recent first. */
    recentIds?: string[];
    lastList?: SkiAreaListQuery;
}

const setup = (initialUrl: string, options: Options = {}): Harness => {
    const opened: string[] = [];
    let recentIds = options.recentIds ?? [];
    const selected: BBox[] = [];
    let lists = 0;
    const pushed: string[] = [];
    const replaced: string[] = [];
    const listeners: (() => void)[] = [];
    const location = { href: initialUrl };
    const fakeWindow = {
        location,
        history: {
            pushState: (_data: unknown, _unused: string, url?: string | URL | null): void => {
                location.href = String(url);
                pushed.push(location.href);
            },
            replaceState: (_data: unknown, _unused: string, url?: string | URL | null): void => {
                location.href = String(url);
                replaced.push(location.href);
            },
        },
        addEventListener: (type: string, listener: () => void): void => {
            if (type === 'popstate') listeners.push(listener);
        },
    } as unknown as BrowserWindow;
    const selector = new UrlRegionSelector(
        {
            openSkiArea: {
                execute: async (id) => {
                    opened.push(id);
                    if (options.unknownIds?.includes(id)) {
                        recentIds = recentIds.filter((recent) => recent !== id);
                        return false;
                    }
                    return !options.unreachableIds?.includes(id);
                },
            },
            selectRegion: { execute: async (bbox) => void selected.push(bbox) },
            showSkiAreaList: { execute: async () => void lists++ },
            lastList: { load: () => options.lastList ?? { tab: 'list', filter: NO_FILTER, sort: DEFAULT_SORT } },
            recentSkiAreas: { execute: () => recentIds.map(area) },
        },
        fakeWindow
    );
    return {
        selector,
        opened,
        selected,
        get lists() {
            return lists;
        },
        pushed,
        replaced,
        href: () => location.href,
        navigate: async (url): Promise<void> => {
            location.href = url;
            listeners.forEach((listener) => listener());
            await new Promise((resolve) => setTimeout(resolve));
        },
    };
};

describe('UrlRegionSelector', () => {
    it('opens the ski area of a deep link', async () => {
        const h = setup('http://app.test/?skiArea=osm-relation-6940815');

        await h.selector.start();

        expect(h.opened).toEqual(['osm-relation-6940815']);
        expect(h.selected).toEqual([]);
    });

    describe('redirect without a selection (FR-SEARCH-012)', () => {
        const MAP = 'http://app.test/?view=ski-areas&tab=map';

        it('leads new visitors to the map of ski areas', async () => {
            const h = setup('http://app.test/');

            await h.selector.start();

            expect(h.href()).toBe(MAP);
            expect(h.lists).toBe(1);
            expect(h.opened).toEqual([]);
            expect(h.pushed).toEqual([]);
        });

        it('keeps the last used filters on the map (FR-SEARCH-018)', async () => {
            const lastList: SkiAreaListQuery = { tab: 'list', filter: { ...NO_FILTER, countries: ['AT'] }, sort: DEFAULT_SORT };
            const h = setup('http://app.test/', { lastList });

            await h.selector.start();

            expect(h.href()).toBe(`${MAP}&country=AT`);
        });

        it('leads returning visitors to the ski area viewed last, keeping the other parameters', async () => {
            const h = setup('http://app.test/?texture=slope', { recentIds: ['b', 'a'] });

            await h.selector.start();

            expect(h.replaced).toEqual(['http://app.test/?texture=slope&skiArea=b']);
            expect(h.opened).toEqual(['b']);
            expect(h.lists).toBe(0);
            expect(h.pushed).toEqual([]);
        });

        it('goes on to the ski area before if the last one has left the catalog', async () => {
            const h = setup('http://app.test/', { recentIds: ['b', 'a'], unknownIds: ['b'] });

            await h.selector.start();

            expect(h.opened).toEqual(['b', 'a']);
            expect(h.href()).toBe('http://app.test/?skiArea=a');
        });

        it('ends at the map if no ski area viewed before is left', async () => {
            const h = setup('http://app.test/', { recentIds: ['a'], unknownIds: ['a'] });

            await h.selector.start();

            expect(h.href()).toBe(MAP);
            expect(h.lists).toBe(1);
        });

        it('stays at the last ski area if it cannot be loaded now, so a reload tries again', async () => {
            const h = setup('http://app.test/', { recentIds: ['b', 'a'], unreachableIds: ['b'] });

            await h.selector.start();

            expect(h.opened).toEqual(['b']);
            expect(h.href()).toBe('http://app.test/?skiArea=b');
        });

        it('redirects from a malformed bbox too', async () => {
            const h = setup('http://app.test/?bbox=10,47,oops');

            await h.selector.start();

            expect(h.selected).toEqual([]);
            expect(h.href()).toBe(MAP);
        });
    });

    describe('list of ski areas (FR-SEARCH-015)', () => {
        it('shows the list of ?view=ski-areas', async () => {
            const h = setup('http://app.test/?view=ski-areas&country=AT');
            await h.selector.start();
            expect(h.lists).toBe(1);
        });

        it('opens the list from a ski area, once', async () => {
            const h = setup('http://app.test/?skiArea=a&texture=slope');
            await h.selector.start();

            await h.selector.selectList();
            await h.selector.selectList();

            expect(h.pushed).toEqual(['http://app.test/?texture=slope&view=ski-areas']);
            expect(h.lists).toBe(1);
        });

        const lastList: SkiAreaListQuery = { tab: 'map', filter: { ...NO_FILTER, countries: ['AT'] }, sort: DEFAULT_SORT };

        it('opens the list with the last used filters (FR-SEARCH-018)', async () => {
            const h = setup('http://app.test/?skiArea=a', { lastList });
            await h.selector.start();

            await h.selector.selectList();

            expect(h.pushed).toEqual(['http://app.test/?view=ski-areas&tab=map&country=AT']);
        });

        it.each(['http://app.test/?view=ski-areas&country=CH', 'http://app.test/?view=ski-areas'])(
            'keeps the filters of the link %s (FR-SEARCH-018)',
            async (url) => {
                const h = setup(url, { lastList });

                await h.selector.start();

                expect(h.lists).toBe(1);
                expect(h.href()).toBe(url);
            }
        );

        it('leaves the filters behind with the list, so going back restores them', async () => {
            const h = setup('http://app.test/?view=ski-areas&country=AT&lifts=3..&sort=name');
            await h.selector.start();

            await h.selector.selectSkiArea(area('a'));
            expect(h.pushed).toEqual(['http://app.test/?skiArea=a']);

            await h.navigate('http://app.test/?view=ski-areas&country=AT&lifts=3..&sort=name');
            expect(h.lists).toBe(2);
        });

        it('prefers a ski area in the URL', async () => {
            const h = setup('http://app.test/?view=ski-areas&skiArea=a');
            await h.selector.start();
            expect(h.opened).toEqual(['a']);
            expect(h.lists).toBe(0);
        });
    });

    it('shows a bbox given in the URL', async () => {
        const h = setup('http://app.test/?bbox=10,47,10.1,47.1');

        await h.selector.start();

        expect(h.selected).toEqual([{ minLon: 10, minLat: 47, maxLon: 10.1, maxLat: 47.1 }]);
    });

    it('puts a selected ski area into the URL, replacing a bbox', async () => {
        const h = setup('http://app.test/?bbox=10,47,10.1,47.1&debug=1');
        await h.selector.start();

        await h.selector.selectSkiArea(area('osm-way-1'));

        expect(h.pushed).toEqual(['http://app.test/?debug=1&skiArea=osm-way-1']);
        expect(h.opened).toEqual(['osm-way-1']);
    });

    it('does not push a history entry when the ski area is already in the URL', async () => {
        const h = setup('http://app.test/?skiArea=osm-way-1');
        await h.selector.start();

        await h.selector.selectSkiArea(area('osm-way-1'));

        expect(h.pushed).toEqual([]);
        expect(h.opened).toEqual(['osm-way-1', 'osm-way-1']);
    });

    it('follows back/forward navigation', async () => {
        const h = setup('http://app.test/?skiArea=a');
        await h.selector.start();

        await h.navigate('http://app.test/?skiArea=b');
        await h.navigate('http://app.test/?view=ski-areas');

        expect(h.opened).toEqual(['a', 'b']);
        expect(h.lists).toBe(1);
    });
});

describe('parseBBoxParam', () => {
    it.each([null, '', '1,2,3', '1,2,3,x', '1,2,,4', '3,2,1,4', '1,4,3,2'])('rejects %s', (value) => {
        expect(parseBBoxParam(value)).toBeUndefined();
    });

    it('parses four numbers', () => {
        expect(parseBBoxParam(' 9.8, 47.2 ,9.9,47.3')).toEqual({ minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 });
    });
});
