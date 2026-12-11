import { describe, expect, it } from 'vitest';
import {
    type BrowserStorage,
    type BrowserWindow,
    DEFAULT_REGION,
    LAST_SKI_AREA_KEY,
    UrlRegionSelector,
    parseBBoxParam,
} from '@/adapters/in/url/url-region-selector';
import type { BBox } from '@/domain/geo';
import type { SkiArea } from '@/domain/ski-area';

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
    pushed: string[];
    replaced: string[];
    stored: Map<string, string>;
    href(): string;
    navigate(url: string): Promise<void>;
}

interface Options {
    lastSkiArea?: string;
    unknownIds?: string[];
    storage?: BrowserStorage | null;
}

const setup = (initialUrl: string, options: Options = {}): Harness => {
    const opened: string[] = [];
    const selected: BBox[] = [];
    const pushed: string[] = [];
    const replaced: string[] = [];
    const listeners: (() => void)[] = [];
    const location = { href: initialUrl };
    const stored = new Map<string, string>(options.lastSkiArea ? [[LAST_SKI_AREA_KEY, options.lastSkiArea]] : []);
    const storage: BrowserStorage = {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => void stored.set(key, value),
        removeItem: (key) => void stored.delete(key),
    };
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
                    return !(options.unknownIds ?? []).includes(id);
                },
            },
            selectRegion: { execute: async (bbox) => void selected.push(bbox) },
        },
        fakeWindow,
        options.storage === null ? undefined : (options.storage ?? storage)
    );
    return {
        selector,
        opened,
        selected,
        pushed,
        replaced,
        stored,
        href: () => location.href,
        navigate: async (url): Promise<void> => {
            location.href = url;
            listeners.forEach((listener) => listener());
            await new Promise((resolve) => setTimeout(resolve));
        },
    };
};

describe('UrlRegionSelector', () => {
    it('shows the default region without parameters', async () => {
        const h = setup('http://app.test/');

        await h.selector.start();

        expect(h.selected).toEqual([DEFAULT_REGION]);
        expect(h.opened).toEqual([]);
    });

    it('opens the ski area of a deep link', async () => {
        const h = setup('http://app.test/?skiArea=osm-relation-6940815');

        await h.selector.start();

        expect(h.opened).toEqual(['osm-relation-6940815']);
        expect(h.selected).toEqual([]);
    });

    describe('last ski area (FR-SEARCH-009)', () => {
        it('remembers a shown ski area', async () => {
            const h = setup('http://app.test/?skiArea=a');
            await h.selector.start();

            await h.selector.selectSkiArea(area('b'));

            expect(h.stored.get(LAST_SKI_AREA_KEY)).toBe('b');
        });

        it('does not remember an unknown ski area', async () => {
            const h = setup('http://app.test/?skiArea=gone', { lastSkiArea: 'a', unknownIds: ['gone'] });

            await h.selector.start();

            expect(h.stored.get(LAST_SKI_AREA_KEY)).toBe('a');
        });

        it('redirects the start page to the last ski area', async () => {
            const h = setup('http://app.test/?debug=1', { lastSkiArea: 'a' });

            await h.selector.start();

            expect(h.replaced).toEqual(['http://app.test/?debug=1&skiArea=a']);
            expect(h.pushed).toEqual([]);
            expect(h.opened).toEqual(['a']);
            expect(h.selected).toEqual([]);
        });

        it.each(['http://app.test/?skiArea=b', 'http://app.test/?bbox=10,47,10.1,47.1'])('keeps an explicit URL %s', async (url) => {
            const h = setup(url, { lastSkiArea: 'a' });

            await h.selector.start();

            expect(h.replaced).toEqual([]);
            expect(h.opened).not.toContain('a');
        });

        it('forgets a last ski area that no longer exists and shows the default region', async () => {
            const h = setup('http://app.test/', { lastSkiArea: 'gone', unknownIds: ['gone'] });

            await h.selector.start();

            expect(h.href()).toBe('http://app.test/');
            expect(h.stored.has(LAST_SKI_AREA_KEY)).toBe(false);
            expect(h.selected).toEqual([DEFAULT_REGION]);
        });

        it('does not redirect when navigating back to the start page', async () => {
            const h = setup('http://app.test/');
            await h.selector.start();
            await h.selector.selectSkiArea(area('a'));

            await h.navigate('http://app.test/');

            expect(h.selected).toEqual([DEFAULT_REGION, DEFAULT_REGION]);
            expect(h.replaced).toEqual([]);
        });

        it.each([
            ['without storage', null],
            [
                'with failing storage',
                {
                    getItem: () => {
                        throw new Error('blocked');
                    },
                    setItem: () => {
                        throw new Error('blocked');
                    },
                    removeItem: () => {
                        throw new Error('blocked');
                    },
                },
            ],
        ])('works %s', async (_name, storage) => {
            const h = setup('http://app.test/', { storage });

            await h.selector.start();
            await h.selector.selectSkiArea(area('a'));

            expect(h.selected).toEqual([DEFAULT_REGION]);
            expect(h.opened).toEqual(['a']);
        });
    });

    it('shows a bbox given in the URL', async () => {
        const h = setup('http://app.test/?bbox=10,47,10.1,47.1');

        await h.selector.start();

        expect(h.selected).toEqual([{ minLon: 10, minLat: 47, maxLon: 10.1, maxLat: 47.1 }]);
    });

    it('falls back to the default region for a malformed bbox', async () => {
        const h = setup('http://app.test/?bbox=10,47,oops');

        await h.selector.start();

        expect(h.selected).toEqual([DEFAULT_REGION]);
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
        await h.navigate('http://app.test/');

        expect(h.opened).toEqual(['a', 'b']);
        expect(h.selected).toEqual([DEFAULT_REGION]);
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
