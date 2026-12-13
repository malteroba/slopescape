import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SkiArea } from '@/domain/ski-area';
import { FakeRegionLoader, FakeSkiAreaView, FakeStatusView } from '~/fakes/fake-ports';

const area: SkiArea = {
    id: 'osm-relation-6940815',
    name: 'Damüls',
    countryCode: 'AT',
    country: 'Austria',
    activities: ['downhill'],
    bbox: { minLon: 9.8, minLat: 47.2, maxLon: 9.9, maxLat: 47.3 },
    isExcerpt: false,
};

interface Harness {
    useCase: OpenSkiAreaUseCase;
    loader: FakeRegionLoader;
    view: FakeSkiAreaView;
    status: FakeStatusView;
    requests: string[];
    resolvers: ((area: SkiArea) => void)[];
    recent: SkiArea[];
    welcomeHides: true[];
    removed: string[];
}

const setup = (get?: (id: string) => Promise<SkiArea>): Harness => {
    const loader = new FakeRegionLoader();
    const view = new FakeSkiAreaView();
    const status = new FakeStatusView();
    const requests: string[] = [];
    const resolvers: ((area: SkiArea) => void)[] = [];
    const recent: SkiArea[] = [];
    const welcomeHides: true[] = [];
    const removed: string[] = [];
    const catalog = {
        get: (id: string): Promise<SkiArea> => {
            requests.push(id);
            return get ? get(id) : new Promise((resolve) => resolvers.push(resolve));
        },
    };
    return {
        useCase: new OpenSkiAreaUseCase({
            catalog,
            loader,
            skiAreaView: view,
            status,
            recent: { add: (shown) => void recent.push(shown), remove: (id) => void removed.push(id) },
            welcome: { hide: () => void welcomeHides.push(true) },
        }),
        loader,
        view,
        status,
        requests,
        resolvers,
        recent,
        welcomeHides,
        removed,
    };
};

describe('OpenSkiAreaUseCase', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('logs the start of loading a ski area to the console', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const h = setup(async () => area);

        await h.useCase.execute('osm-relation-6940815');

        expect(log).toHaveBeenCalledWith('Loading ski area Damüls (osm-relation-6940815)');
    });

    it('logs nothing for an unknown ski area', async () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const h = setup(() => Promise.reject(new Error('Ski area not found')));

        await h.useCase.execute('osm-relation-1');

        expect(log).not.toHaveBeenCalled();
    });

    it('looks up the ski area, shows it and loads its region as that ski area', async () => {
        const h = setup(async () => area);

        await expect(h.useCase.execute('osm-relation-6940815')).resolves.toBe(true);

        expect(h.requests).toEqual(['osm-relation-6940815']);
        expect(h.status.events).toEqual(['loading:ski-area', 'done:ski-area']);
        expect(h.view.shown).toEqual(['osm-relation-6940815']);
        expect(h.loader.loads).toEqual([{ request: { bbox: area.bbox, skiAreaId: 'osm-relation-6940815' }, current: true }]);
    });

    it('remembers a shown ski area as recent (FR-SEARCH-011)', async () => {
        const h = setup(async () => area);

        await h.useCase.execute('osm-relation-6940815');

        expect(h.recent).toEqual([area]);
        expect(h.welcomeHides).toHaveLength(1);
    });

    it('reports unknown ski areas without loading terrain', async () => {
        const h = setup(async () => {
            throw new Error('Ski area "x" not found.');
        });

        await expect(h.useCase.execute('x')).resolves.toBe(false);

        expect(h.status.events).toEqual(['loading:ski-area', 'error:Ski area "x" not found.', 'done:ski-area']);
        expect(h.view.shown).toEqual([]);
        expect(h.loader.loads).toEqual([]);
        expect(h.recent).toEqual([]);
        expect(h.welcomeHides).toEqual([]);
        // forgotten, e.g. a recently viewed ski area that left the catalog
        expect(h.removed).toEqual(['x']);
    });

    it('ignores a lookup that finishes after a newer selection', async () => {
        const h = setup();
        const first = h.useCase.execute('first');
        const second = h.useCase.execute('second');

        h.resolvers[1]!({ ...area, id: 'second' });
        await expect(second).resolves.toBe(true);
        h.resolvers[0]!({ ...area, id: 'first' });
        await expect(first).resolves.toBe(false);

        expect(h.view.shown).toEqual(['second']);
        expect(h.loader.loads).toHaveLength(1);
    });
});
