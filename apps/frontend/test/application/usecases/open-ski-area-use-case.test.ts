import { afterEach, describe, expect, it, vi } from 'vitest';
import { SkiAreaNotFoundError } from '@/application/ports/ski-area-catalog';
import type { RegionData } from '@/application/services/region-data';
import { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import type { SkiAreaFeatures, SkiFeature } from '@/domain/map-data/ski-feature';
import type { SkiArea } from '@/domain/ski-areas/ski-area';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeRegionLoader, FakeRunDifficultyEstimator, FakeSkiAreaView, FakeStatusView, rampGrid } from '~/fakes/fake-ports';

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
    listHides: true[];
    removed: string[];
}

const setup = (get?: (id: string) => Promise<SkiArea>): Harness => {
    const loader = new FakeRegionLoader();
    const view = new FakeSkiAreaView();
    const status = new FakeStatusView();
    const requests: string[] = [];
    const resolvers: ((area: SkiArea) => void)[] = [];
    const recent: SkiArea[] = [];
    const listHides: true[] = [];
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
            skiAreaList: { hide: () => void listHides.push(true) },
        }),
        loader,
        view,
        status,
        requests,
        resolvers,
        recent,
        listHides,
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

    it('loads the region with the run convention of the ski area (FR-FEAT-003)', async () => {
        const h = setup(async () => ({ ...area, runConvention: 'north_america' }));

        await h.useCase.execute('osm-relation-6940815');

        expect(h.loader.loads[0]!.request).toMatchObject({ runConvention: 'north_america' });
    });

    it('remembers a shown ski area as recent (FR-SEARCH-011)', async () => {
        const h = setup(async () => area);

        await h.useCase.execute('osm-relation-6940815');

        expect(h.recent).toEqual([area]);
        expect(h.listHides).toHaveLength(1);
    });

    it('reports unknown ski areas without loading terrain', async () => {
        const h = setup(async () => {
            throw new SkiAreaNotFoundError('x');
        });

        await expect(h.useCase.execute('x')).resolves.toBe(false);

        expect(h.status.events).toEqual(['loading:ski-area', 'error:Ski area "x" not found.', 'done:ski-area']);
        expect(h.view.shown).toEqual([]);
        expect(h.loader.loads).toEqual([]);
        expect(h.recent).toEqual([]);
        // forgotten, e.g. a recently viewed ski area that left the catalog
        expect(h.removed).toEqual(['x']);
    });

    it('keeps a recent ski area that only could not be looked up now (FR-SEARCH-011)', async () => {
        const h = setup(() => Promise.reject(new Error('Failed to fetch')));

        await expect(h.useCase.execute('x')).resolves.toBe(false);

        expect(h.status.events).toContain('error:Failed to fetch');
        expect(h.removed).toEqual([]);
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

describe('OpenSkiAreaUseCase figures (FR-SEARCH-013)', () => {
    const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
    const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
    const run: SkiFeature = {
        kind: 'run',
        uses: ['downhill'],
        difficulty: 'easy',
        isArea: false,
        lines: [
            [
                { lon: 9.86, lat: 47.3 },
                { lon: 9.9, lat: 47.3 },
            ],
        ],
    };

    const open = async (shown: SkiArea, features: SkiFeature[] = [run]): Promise<{ view: FakeSkiAreaView }> => {
        const view = new FakeSkiAreaView();
        const data = {
            skiFeaturesOnTerrain: async (): Promise<SkiAreaFeatures> => {
                return { features: await new FakeRunDifficultyEstimator().estimate(features, model), attribution: '' };
            },
        };
        const state = { terrain: { bbox, data: data as unknown as RegionData, model, attribution: '' } };
        const useCase = new OpenSkiAreaUseCase({
            catalog: { get: () => Promise.resolve(shown) },
            loader: new FakeRegionLoader(),
            skiAreaView: view,
            status: new FakeStatusView(),
            state,
        });
        await useCase.execute(shown.id);
        return { view };
    };

    it('computes the figures from the loaded runs when the statistics are incomplete', async () => {
        const { view } = await open({ ...area, statistics: { runLengthKm: { easy: 3 } } });

        expect(view.computed).toHaveLength(1);
        expect(Object.keys(view.computed[0]!.runLengthKm)).toEqual(['easy']);
        expect(view.computed[0]!.minElevationM).toBeDefined();
    });

    const complete = { runLengthKm: { easy: 3 }, minElevationM: 1000, maxElevationM: 2000 };

    it('computes nothing when the statistics are complete and every difficulty is mapped', async () => {
        const { view } = await open({ ...area, statistics: complete });

        expect(view.computed).toEqual([]);
    });

    it('measures the runs with an estimated difficulty only, when the statistics are complete (Q11)', async () => {
        const unrated: SkiFeature = { kind: 'run', uses: ['downhill'], isArea: false, lines: run.lines };
        const { view } = await open({ ...area, statistics: complete }, [run, unrated]);

        expect(view.computed).toHaveLength(1);
        expect(Object.keys(view.computed[0]!.runLengthKm)).toEqual(Object.keys(view.computed[0]!.estimatedRunLengthKm));
        expect(view.computed[0]!.estimatedRunLengthKm).toEqual(view.computed[0]!.runLengthKm);
        expect(Object.keys(view.computed[0]!.runLengthKm)).toEqual(['easy']);
    });
});
