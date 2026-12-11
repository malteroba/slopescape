import { describe, expect, it } from 'vitest';
import { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SkiArea } from '@/domain/ski-area';
import { FakeRegionLoader, FakeSkiAreaView, FakeSkiFeatureRepository, FakeStatusView } from '~/fakes/fake-ports';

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
    features: FakeSkiFeatureRepository;
    view: FakeSkiAreaView;
    status: FakeStatusView;
    requests: string[];
    resolvers: ((area: SkiArea) => void)[];
}

const setup = (get?: (id: string) => Promise<SkiArea>): Harness => {
    const loader = new FakeRegionLoader();
    const features = new FakeSkiFeatureRepository();
    const view = new FakeSkiAreaView();
    const status = new FakeStatusView();
    const requests: string[] = [];
    const resolvers: ((area: SkiArea) => void)[] = [];
    const catalog = {
        get: (id: string): Promise<SkiArea> => {
            requests.push(id);
            return get ? get(id) : new Promise((resolve) => resolvers.push(resolve));
        },
    };
    return {
        useCase: new OpenSkiAreaUseCase({ catalog, features, loader, skiAreaView: view, status }),
        loader,
        features,
        view,
        status,
        requests,
        resolvers,
    };
};

describe('OpenSkiAreaUseCase', () => {
    it('looks up the ski area, shows it and loads its region with lifts and runs', async () => {
        const h = setup(async () => area);

        await h.useCase.execute('osm-relation-6940815');

        expect(h.requests).toEqual(['osm-relation-6940815']);
        expect(h.status.events).toEqual(['loading:ski-area']);
        expect(h.view.shown).toEqual(['osm-relation-6940815']);
        expect(h.features.requests).toEqual(['osm-relation-6940815']);
        expect(h.loader.loads).toEqual([{ bbox: area.bbox, current: true, features: h.features.result }]);
    });

    it('reports unknown ski areas without loading terrain', async () => {
        const h = setup(async () => {
            throw new Error('Ski area "x" not found.');
        });

        await h.useCase.execute('x');

        expect(h.status.events).toEqual(['loading:ski-area', 'error:Ski area "x" not found.']);
        expect(h.view.shown).toEqual([]);
        expect(h.loader.loads).toEqual([]);
        expect(h.features.requests).toEqual([]);
    });

    it('ignores a lookup that finishes after a newer selection', async () => {
        const h = setup();
        const first = h.useCase.execute('first');
        const second = h.useCase.execute('second');

        h.resolvers[1]!({ ...area, id: 'second' });
        await second;
        h.resolvers[0]!({ ...area, id: 'first' });
        await first;

        expect(h.view.shown).toEqual(['second']);
        expect(h.loader.loads).toHaveLength(1);
    });
});
