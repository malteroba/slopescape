import { describe, expect, it } from 'vitest';
import { UrlSkiAreaListStore } from '@/adapters/out/url/url-ski-area-list-store';
import { DEFAULT_SORT, NO_FILTER, type SkiAreaListQuery } from '@/domain/ski-areas/ski-area-list';
import { FakeUrlWindow } from '~/fakes/fake-url-window';

const store = (href: string): { store: UrlSkiAreaListStore; window: FakeUrlWindow } => {
    const window = new FakeUrlWindow(href);
    return { store: new UrlSkiAreaListStore(window.asWindow), window };
};

const FULL: SkiAreaListQuery = {
    tab: 'map',
    filter: {
        text: 'ski & fun',
        countries: ['AT', 'CH'],
        ranges: { runs: { min: 50 }, lifts: { max: 20 }, elevation: { min: 762, max: 2500 }, vertical: { min: 152.4 } },
        slopes: 'easy',
        snowflakes: 4,
    },
    sort: { key: 'name', descending: false },
};

describe('UrlSkiAreaListStore (FR-SEARCH-016)', () => {
    it('reads the defaults from a URL without filters', () => {
        expect(store('https://example.test/?view=ski-areas').store.load()).toEqual({ tab: 'list', filter: NO_FILTER, sort: DEFAULT_SORT });
    });

    it('reads back what it has written, replacing the history entry and keeping other parameters', () => {
        const { store: urlStore, window } = store('https://example.test/?view=ski-areas&runs=pistes');

        urlStore.save(FULL);

        expect(window.replaced).toHaveLength(1);
        const params = new URL(window.location.href).searchParams;
        expect(params.get('view')).toBe('ski-areas');
        expect(params.get('runs')).toBe('pistes');
        expect(params.get('tab')).toBe('map');
        expect(params.get('runLength')).toBe('50..');
        expect(params.get('snow')).toBe('4');
        expect(urlStore.load()).toEqual(FULL);
    });

    it('leaves defaults out of the URL', () => {
        const { store: urlStore, window } = store(
            'https://example.test/?view=ski-areas&tab=map&q=a&lifts=3..&sort=name&slopes=easy&snow=3&favourites=1'
        );

        urlStore.save({ tab: 'list', filter: NO_FILTER, sort: DEFAULT_SORT });

        expect(window.location.href).toBe('https://example.test/?view=ski-areas');
    });

    it('ignores invalid values', () => {
        const url = 'https://example.test/?country=AT,xx,AT&lifts=9..3&highest=..&runLength=a..b&slopes=flat&snow=6&sort=-size&tab=globe';

        expect(store(url).store.load()).toEqual({ tab: 'list', filter: { ...NO_FILTER, countries: ['AT'] }, sort: DEFAULT_SORT });
    });

    it('ignores the former region filter of older links and removes it from the URL', () => {
        const { store: urlStore, window } = store('https://example.test/?view=ski-areas&country=AT&region=AT:Tyrol');

        const query = urlStore.load();
        urlStore.save(query);

        expect(query.filter).toEqual({ ...NO_FILTER, countries: ['AT'] });
        expect(new URL(window.location.href).searchParams.has('region')).toBe(false);
    });
});
