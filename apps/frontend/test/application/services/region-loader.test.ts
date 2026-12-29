import { describe, expect, it, vi } from 'vitest';
import type { RegionDataSources } from '@/application/services/region-data';
import { RegionLoader } from '@/application/services/region-loader';
import { ViewerState } from '@/application/services/viewer-state';
import type { Cliffs } from '@/domain/map-data/cliff';
import type { Dams } from '@/domain/map-data/dam';
import type { LandCover } from '@/domain/map-data/land-cover';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import type { TerrainMeshInput } from '@/domain/terrain/terrain-mesh';
import { initialViewFor } from '@/domain/view/view-state';
import {
    FakeAttributionView,
    type FakeCliffRepository,
    type FakeDamRepository,
    type FakeLandCoverRepository,
    FakeLayerGeometryBuilder,
    FakeMapLayer,
    FakeSceneRenderer,
    FakeStatusView,
    FakeTerrainLightBaker,
    FakeTerrainMeshBuilder,
    FakeTerrainRepository,
    FakeViewStore,
    fakeRegionSources,
} from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

function setup(): {
    terrain: FakeTerrainRepository;
    renderer: FakeSceneRenderer;
    status: FakeStatusView;
    attributions: FakeAttributionView;
    state: ViewerState;
    painter: { paints: number; paint: () => Promise<void> };
    sources: RegionDataSources;
    geometry: FakeLayerGeometryBuilder;
} {
    return {
        sources: fakeRegionSources(),
        geometry: new FakeLayerGeometryBuilder(),
        terrain: new FakeTerrainRepository(),
        renderer: new FakeSceneRenderer(),
        status: new FakeStatusView(),
        attributions: new FakeAttributionView(),
        state: new ViewerState(),
        painter: {
            paints: 0,
            async paint(): Promise<void> {
                this.paints++;
            },
        },
    };
}

describe('RegionLoader', () => {
    it('clears the shown terrain with its attributions and drops a pending load (FR-SEARCH-012)', async () => {
        const deps = setup();
        const loader = new RegionLoader(deps);
        await loader.load({ bbox });
        const pending = loader.begin();

        const ticket = loader.clear();

        expect(pending()).toBe(false);
        expect(ticket()).toBe(true);
        expect(deps.renderer.clears).toBe(1);
        expect(deps.state.terrain).toBeUndefined();
        expect(deps.attributions.shown.at(-1)).toEqual({ onMap: [], about: [] });
    });

    it('removes the shown terrain at once when another region is loaded, but not when the same one is built again (FR-SEARCH-019)', async () => {
        const deps = setup();
        const loader = new RegionLoader(deps);
        await loader.load({ bbox });
        expect(deps.renderer.clears).toBe(0);

        const next = loader.load({ bbox: { ...bbox, minLon: bbox.minLon + 0.01 } });

        expect(deps.renderer.clears).toBe(1);
        expect(deps.state.terrain).toBeUndefined();
        expect(deps.attributions.shown.at(-1)).toEqual({ onMap: [], about: [] });
        await next;
        expect(deps.state.terrain).toBeDefined();

        await loader.reload();
        expect(deps.renderer.clears).toBe(1);
    });

    it('loads terrain, renders it, stores the initial view and shows the attribution', async () => {
        const deps = setup();

        await new RegionLoader(deps, { maxGridSize: 256 }).load({ bbox });

        expect(deps.terrain.requests).toEqual([{ bbox, maxSize: 256 }]);
        expect(deps.renderer.shown).toHaveLength(1);
        expect(deps.renderer.shown[0]!.view).toEqual(initialViewFor(deps.renderer.shown[0]!.model));
        expect(deps.attributions.shown).toEqual([{ onMap: [], about: ['fake attribution'] }]);
        expect(deps.state.terrain).toMatchObject({ bbox, attribution: 'fake attribution' });
        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain', 'done:model']);
        expect(deps.painter.paints).toBe(1);
    });

    describe('water channels (FR-TERRAIN-012)', () => {
        const river = {
            id: 'river',
            type: 'line' as const,
            kind: 'river' as const,
            line: [
                { lon: bbox.minLon, lat: (bbox.minLat + bbox.maxLat) / 2 },
                { lon: bbox.maxLon, lat: (bbox.minLat + bbox.maxLat) / 2 },
            ],
        };
        const waterChannels = DEFAULT_RENDERING_STYLE;

        it('lowers the terrain under the water before it is shown', async () => {
            const deps = setup();
            (deps.sources.landCover as FakeLandCoverRepository).result = { features: [river], attribution: 'land cover data' };

            await new RegionLoader(deps, { waterChannels }).load({ bbox });

            expect(deps.renderer.shown).toHaveLength(1);
            expect(Math.max(...deps.renderer.shown[0]!.model.channelDepths!)).toBe(waterChannels.water.channelDepth);
        });

        it('shows the terrain as surveyed if the water takes long, and builds it again once it is there', async () => {
            const deps = setup();
            let arrive!: (result: LandCover) => void;
            deps.sources.landCover = { load: () => new Promise((resolve) => (arrive = resolve)) };

            await new RegionLoader(deps, { waterChannels, mapWaitMs: 0 }).load({ bbox });
            expect(deps.renderer.shown.map(({ model }) => model.channelDepths)).toEqual([undefined]);

            arrive({ features: [river], attribution: 'land cover data' });
            await vi.waitFor(() => expect(deps.renderer.shown).toHaveLength(2));
            expect(deps.renderer.shown[1]!.model.channelDepths).toBeDefined();
        });

        it('shows the terrain as surveyed if the water fails to load', async () => {
            const deps = setup();
            (deps.sources.landCover as FakeLandCoverRepository).failWith = new Error('offline');

            await new RegionLoader(deps, { waterChannels }).load({ bbox });

            expect(deps.renderer.shown.map(({ model }) => model.channelDepths)).toEqual([undefined]);
        });
    });

    describe('ground under dams (FR-FEAT-025)', () => {
        it('is built again if the dams come late', async () => {
            const deps = setup();
            let arrive!: (result: Dams) => void;
            deps.sources.dams = { load: () => new Promise((resolve) => (arrive = resolve)) };

            await new RegionLoader(deps, { dams: DEFAULT_RENDERING_STYLE.dams, mapWaitMs: 0 }).load({ bbox });
            expect(deps.renderer.shown).toHaveLength(1);

            arrive({ dams: [{ id: 'way/1', ring: [] }], attribution: 'dam data' });
            await vi.waitFor(() => expect(deps.renderer.shown).toHaveLength(2));
        });

        it('stays as surveyed if the dams fail to load', async () => {
            const deps = setup();
            (deps.sources.dams as FakeDamRepository).failWith = new Error('offline');

            await new RegionLoader(deps, { dams: DEFAULT_RENDERING_STYLE.dams }).load({ bbox });

            expect(deps.renderer.shown.map(({ model }) => model.channelDepths)).toEqual([undefined]);
        });
    });

    describe('ground along cliffs (FR-FEAT-012)', () => {
        const middle = (bbox.minLat + bbox.maxLat) / 2;
        const cliffs: Cliffs = {
            cliffs: [
                {
                    id: 'way/1',
                    line: [
                        { lon: bbox.minLon, lat: middle },
                        { lon: bbox.maxLon, lat: middle },
                    ],
                },
            ],
            attribution: 'cliff data',
        };
        const meshes = (): { inputs: TerrainMeshInput[]; build: (input: TerrainMeshInput) => Promise<never> } => {
            const inputs: TerrainMeshInput[] = [];
            return {
                inputs,
                build: (input) => {
                    inputs.push(input);
                    return Promise.reject(new Error('not needed'));
                },
            };
        };

        it('is followed closely by the low-poly mesh', async () => {
            const deps = { ...setup(), meshes: meshes() };
            (deps.sources.cliffs as FakeCliffRepository).result = cliffs;

            await new RegionLoader(deps, { maxErrorM: 4, cliffErrorM: 1 }).load({ bbox });

            expect(deps.meshes.inputs).toHaveLength(1);
            expect(deps.meshes.inputs[0]!.fine?.errorM).toBe(1);
            expect(deps.meshes.inputs[0]!.fine?.mask).toContain(1);
        });

        it('is built again if the cliffs come late', async () => {
            const deps = { ...setup(), meshes: meshes() };
            let arrive!: (result: Cliffs) => void;
            deps.sources.cliffs = { load: () => new Promise((resolve) => (arrive = resolve)) };

            await new RegionLoader(deps, { maxErrorM: 4, cliffErrorM: 1, mapWaitMs: 0 }).load({ bbox });
            expect(deps.meshes.inputs.map(({ fine }) => fine)).toEqual([undefined]);

            arrive(cliffs);
            await vi.waitFor(() => expect(deps.meshes.inputs).toHaveLength(2));
            expect(deps.meshes.inputs[1]!.fine).toBeDefined();
        });
    });

    describe('saved view (FR-CAM-007)', () => {
        it('restores the saved view of the same region', async () => {
            const views = new FakeViewStore();
            const deps = { ...setup(), views };
            await new RegionLoader(deps).load({ bbox });
            const initial = deps.renderer.shown[0]!.view;
            const saved = {
                cameraPosition: { ...initial.cameraPosition, x: initial.cameraPosition.x - 10 },
                target: { ...initial.target, z: initial.target.z + 5 },
            };
            views.save(bbox, saved);

            await new RegionLoader(deps).load({ bbox });

            expect(deps.renderer.shown[1]!.view).toEqual(saved);
        });

        it('uses the initial view for another region', async () => {
            const views = new FakeViewStore();
            views.save({ ...bbox, minLon: 9 }, { cameraPosition: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } });
            const deps = { ...setup(), views };

            await new RegionLoader(deps).load({ bbox });

            expect(deps.renderer.shown[0]!.view).toEqual(initialViewFor(deps.renderer.shown[0]!.model));
        });

        it('ignores a saved view that does not fit the terrain', async () => {
            const views = new FakeViewStore();
            views.save(bbox, { cameraPosition: { x: 0, y: 1e9, z: 0 }, target: { x: 0, y: 0, z: 0 } });
            const deps = { ...setup(), views };

            await new RegionLoader(deps).load({ bbox });

            expect(deps.renderer.shown[0]!.view).toEqual(initialViewFor(deps.renderer.shown[0]!.model));
        });
    });

    describe('low-poly surface (ADR-0023)', () => {
        it('renders the simplified mesh when an error is set', async () => {
            const deps = setup();
            const meshes = new FakeTerrainMeshBuilder();

            await new RegionLoader({ ...deps, meshes }, { maxErrorM: 4 }).load({ bbox });

            expect(meshes.inputs.map(({ maxErrorM }) => maxErrorM)).toEqual([4]);
            expect(deps.renderer.shown[0]?.model.surface).toBe('simplified');
            expect(deps.state.terrain?.model.surface).toBe('simplified');
        });

        it('renders the full grid for an error of 0', async () => {
            const deps = setup();
            const meshes = new FakeTerrainMeshBuilder();

            await new RegionLoader({ ...deps, meshes }, { maxErrorM: 0 }).load({ bbox });

            expect(meshes.inputs).toHaveLength(0);
            expect(deps.renderer.shown[0]?.model.surface).toBe('grid');
        });

        it('falls back to the full grid when the mesh cannot be built', async () => {
            const deps = setup();
            const meshes = new FakeTerrainMeshBuilder();
            meshes.failWith = new Error('worker gone');

            await new RegionLoader({ ...deps, meshes }, { maxErrorM: 4 }).load({ bbox });

            expect(deps.renderer.shown[0]?.model.surface).toBe('grid');
            expect(deps.status.events).not.toContainEqual(expect.stringContaining('worker gone'));
        });
    });

    describe('terrain light (ADR-0040)', () => {
        it('bakes the light of the shown terrain after the layers and shows it', async () => {
            const deps = setup();
            const lights = new FakeTerrainLightBaker();
            const layer = new FakeMapLayer('lifts');

            await new RegionLoader({ ...deps, lights, layers: [layer] }, { terrainLight: true, maxLightSize: 256 }).load({ bbox });

            expect(lights.models).toEqual([deps.renderer.shown[0]!.model]);
            expect(lights.maxSizes).toEqual([256]);
            expect(deps.renderer.lights).toHaveLength(1);
            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['lifts']);
        });

        it('bakes nothing when switched off', async () => {
            const deps = setup();
            const lights = new FakeTerrainLightBaker();

            await new RegionLoader({ ...deps, lights }, { terrainLight: false }).load({ bbox });

            expect(lights.models).toHaveLength(0);
            expect(deps.renderer.lights).toHaveLength(0);
        });

        it('keeps the even light without an error when the bake fails', async () => {
            const deps = setup();
            const lights = new FakeTerrainLightBaker();
            lights.failWith = new Error('worker gone');

            await new RegionLoader({ ...deps, lights }, { terrainLight: true }).load({ bbox });

            expect(deps.renderer.lights).toHaveLength(0);
            expect(deps.status.events).not.toContainEqual(expect.stringContaining('worker gone'));
        });

        it('drops the light of a superseded selection', async () => {
            const deps = setup();
            const lights = new FakeTerrainLightBaker();
            const loader = new RegionLoader({ ...deps, lights }, { terrainLight: true });
            const first = loader.begin();
            const loading = loader.load({ bbox }, first);
            loader.begin();
            await loading;

            expect(deps.renderer.lights).toHaveLength(0);
        });
    });

    it('logs the total build time once the light is shown, not for a superseded selection', async () => {
        const deps = setup();
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
        const totals = (): unknown[] =>
            log.mock.calls.map(([message]) => message).filter((message) => /^Region built/.test(String(message)));
        const loader = new RegionLoader({ ...deps, lights: new FakeTerrainLightBaker() }, { terrainLight: true });
        try {
            const superseded = loader.load({ bbox });
            loader.begin();
            await superseded;
            expect(totals()).toHaveLength(0);

            await loader.load({ bbox });
            expect(totals()).toEqual([expect.stringMatching(/^Region built in \d+ms \(\d+ms with loading the elevation data\)$/)]);
        } finally {
            log.mockRestore();
        }
    });

    it('reports loading errors without rendering', async () => {
        const deps = setup();
        deps.terrain.failWith = new Error('Region too large');

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.shown).toHaveLength(0);
        expect(deps.state.terrain).toBeUndefined();
        expect(deps.status.events).toEqual(['loading:terrain', 'error:Region too large', 'done:terrain']);
        expect(deps.painter.paints).toBe(0);
    });

    it('builds the 3D model as a step of its own, ended only once a renderer that is still loading shows the terrain (NFR-PERF-007)', async () => {
        const deps = setup();
        let show: () => void = () => undefined;
        deps.renderer.showTerrain = (model, view, opened): Promise<void> =>
            new Promise((resolve) => {
                show = (): void => {
                    deps.renderer.shown.push({ model, view, opened });
                    resolve();
                };
            });
        const loading = new RegionLoader(deps).load({ bbox });
        await vi.waitFor(() => expect(deps.state.terrain).toBeDefined());

        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain']);
        show();
        await loading;
        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain', 'done:model']);
        expect(deps.attributions.shown.at(-1)).toEqual({ onMap: [], about: ['fake attribution'] });
    });

    it('reports a renderer that could not be loaded', async () => {
        const deps = setup();
        deps.renderer.showTerrain = (): Promise<void> => Promise.reject(new Error('No WebGL'));

        await new RegionLoader(deps).load({ bbox });

        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain', 'error:No WebGL', 'done:model']);
        expect(deps.painter.paints).toBe(0);
    });

    it('drops the result of a superseded selection', async () => {
        const deps = setup();
        const loader = new RegionLoader(deps);
        const stale = loader.begin();
        loader.begin();

        await loader.load({ bbox }, stale);

        expect(deps.renderer.shown).toHaveLength(0);
        expect(deps.state.terrain).toBeUndefined();
        expect(deps.status.events).toEqual(['loading:terrain', 'done:terrain']);
        expect(deps.painter.paints).toBe(0);
    });

    it('does not report errors of a superseded selection', async () => {
        const deps = setup();
        deps.terrain.failWith = new Error('Region too large');
        const loader = new RegionLoader(deps);
        const stale = loader.begin();
        loader.begin();

        await loader.load({ bbox }, stale);

        expect(deps.status.events).toEqual(['loading:terrain', 'done:terrain']);
    });

    it('requests every layer for the region and shows them on the new terrain with their attributions', async () => {
        const runs = new FakeMapLayer('runs');
        const buildings = new FakeMapLayer('buildings');
        const deps = { ...setup(), layers: [runs, buildings] };
        const request = { bbox, skiAreaId: 'area-1' };

        await new RegionLoader(deps).load(request);

        expect(runs.requests).toEqual([request]);
        expect(buildings.requests).toEqual([request]);
        expect(deps.geometry.builds.map(({ build, model }) => [build, model])).toEqual([
            [runs.build, deps.renderer.shown[0]!.model],
            [buildings.build, deps.renderer.shown[0]!.model],
        ]);
        expect(deps.renderer.layers).toEqual([
            { id: 'runs', geometry: deps.geometry.geometry },
            { id: 'buildings', geometry: deps.geometry.geometry },
        ]);
        expect(deps.state.attributions).toEqual({ onMap: ['runs data', 'buildings data'], about: ['fake attribution'] });
        expect(deps.attributions.shown.at(-1)).toEqual(deps.state.attributions);
    });

    describe('reloadLayer (FR-FEAT-013)', () => {
        it('loads and shows one layer of the current region again, from the same region data', async () => {
            const runs = new FakeMapLayer('runs');
            const buildings = new FakeMapLayer('buildings');
            const deps = { ...setup(), layers: [runs, buildings] };
            const loader = new RegionLoader(deps);
            await loader.load({ bbox, skiAreaId: 'area-1' });

            await loader.reloadLayer('runs');

            expect(runs.requests).toHaveLength(2);
            expect(buildings.requests).toHaveLength(1);
            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['runs', 'buildings', 'runs']);
            expect(deps.terrain.requests).toHaveLength(1);
        });

        it('does nothing before a terrain is shown or for an unknown layer', async () => {
            const runs = new FakeMapLayer('runs');
            const deps = { ...setup(), layers: [runs] };
            const loader = new RegionLoader(deps);

            await loader.reloadLayer('runs');
            await loader.load({ bbox });
            await loader.reloadLayer('lifts');

            expect(runs.requests).toHaveLength(1);
        });

        it('loads all affected layers again (reloadLayers)', async () => {
            const layers = ['lifts', 'labels', 'runs'].map((id) => new FakeMapLayer(id));
            const deps = { ...setup(), layers };
            const loader = new RegionLoader(deps);
            await loader.load({ bbox });

            await loader.reloadLayers(({ id }) => id !== 'lifts');

            expect(layers.map(({ requests }) => requests.length)).toEqual([1, 2, 2]);
        });

        it('drops a build started before a later reload of the same layer', async () => {
            const runs = new FakeMapLayer('runs');
            const deps = { ...setup(), layers: [runs] };
            const loader = new RegionLoader(deps);
            await loader.load({ bbox });
            let release: (attribution: string) => void = () => undefined;
            runs.outcome = new Promise((resolve) => (release = resolve));
            const first = loader.reloadLayer('runs');
            runs.outcome = Promise.resolve('runs data');

            await loader.reloadLayer('runs');
            release('stale');
            await first;

            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['runs', 'runs']);
        });
    });

    it('shares one RegionData per selection between the layers and the state (ADR-0021)', async () => {
        const deps = setup();

        await new RegionLoader(deps).load({ bbox, skiAreaId: 'area-1' });

        expect(deps.state.terrain?.data.request).toEqual({ bbox, skiAreaId: 'area-1' });
    });

    describe('object categories (FR-FEAT-006)', () => {
        const forest = (): FakeMapLayer => Object.assign(new FakeMapLayer('forest'), { objectCategory: 'forests' as const });

        it('neither loads nor shows the layers of a category switched off', async () => {
            const layer = forest();
            const deps = { ...setup(), layers: [layer, new FakeMapLayer('lifts')] };
            deps.state.objectCategories = new Set(['water']);

            await new RegionLoader(deps).load({ bbox });

            expect(layer.requests).toHaveLength(0);
            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['lifts']);
        });

        it('removes a layer switched off with its attribution and shows it again', async () => {
            const deps = { ...setup(), layers: [forest()] };
            const loader = new RegionLoader(deps);
            await loader.load({ bbox });
            expect(deps.state.attributions.onMap).toContain('forest data');

            deps.state.objectCategories = new Set();
            await loader.reloadLayer('forest');
            expect(deps.renderer.removedLayers).toEqual(['forest']);
            expect(deps.state.attributions.onMap).not.toContain('forest data');

            deps.state.objectCategories = new Set(['forests']);
            await loader.reloadLayer('forest');
            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['forest', 'forest']);
            expect(deps.state.attributions.onMap).toContain('forest data');
        });

        it('drops a layer still loading when it is switched off', async () => {
            const layer = forest();
            let release: (attribution: string) => void = () => undefined;
            layer.outcome = new Promise((resolve) => (release = resolve));
            const deps = { ...setup(), layers: [layer] };
            const loader = new RegionLoader(deps);
            const loading = loader.load({ bbox });

            deps.state.objectCategories = new Set();
            await loader.reloadLayer('forest');
            release('late');
            await loading;

            expect(deps.renderer.layers).toEqual([]);
        });
    });

    describe('reload (FR-SET-002/005)', () => {
        const landCoverLayer = (): FakeMapLayer => {
            const layer = new FakeMapLayer('forest');
            const load = layer.load.bind(layer);
            layer.load = (data) => data.landCover().then(() => load(data)!);
            return layer;
        };

        it('builds the region again with the current options, without loading the map data twice', async () => {
            const deps = { ...setup(), layers: [landCoverLayer()] };
            const options = { maxGridSize: 1024, verticalExaggeration: 1 };
            const loader = new RegionLoader(deps, options);
            await loader.load({ bbox });
            Object.assign(options, { maxGridSize: 512, verticalExaggeration: 2 });

            await loader.reload();

            expect(deps.terrain.requests.map(({ maxSize }) => maxSize)).toEqual([1024, 512]);
            expect(deps.renderer.shown.map(({ model }) => model.verticalExaggeration)).toEqual([1, 2]);
            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['forest', 'forest']);
            expect((deps.sources.landCover as FakeLandCoverRepository).requests).toHaveLength(1);
            expect(deps.painter.paints).toBe(2);
        });

        it('keeps the camera view, at the height of the exaggerated terrain', async () => {
            const views = new FakeViewStore();
            const deps = { ...setup(), views };
            const options = { verticalExaggeration: 1 };
            const loader = new RegionLoader(deps, options);
            await loader.load({ bbox });
            const { cameraPosition, target } = deps.renderer.shown[0]!.view;
            views.save(bbox, { cameraPosition: { ...cameraPosition, x: 100 }, target });
            options.verticalExaggeration = 2;

            await loader.reload();

            expect(deps.renderer.shown[1]!.view).toEqual({
                cameraPosition: { ...cameraPosition, x: 100, y: cameraPosition.y + target.y },
                target: { ...target, y: 2 * target.y },
            });
        });

        it('arrives at a region that is opened, not at one that is built again (FR-CAM-011)', async () => {
            const deps = setup();
            const loader = new RegionLoader(deps);

            await loader.load({ bbox });
            await loader.reload();
            await loader.load({ bbox });

            expect(deps.renderer.shown.map(({ opened }) => opened)).toEqual([true, false, true]);
        });

        it('does nothing without a region', async () => {
            const deps = setup();
            const loader = new RegionLoader(deps);

            await loader.reload();
            await loader.load({ bbox });
            loader.clear();
            await loader.reload();

            expect(deps.terrain.requests).toHaveLength(1);
        });

        it('supersedes a build still loading, whose load then waits for the new one', async () => {
            const deps = { ...setup(), layers: [new FakeMapLayer('runs')] };
            const loader = new RegionLoader(deps);
            const ticket = loader.begin();
            const loading = loader.load({ bbox }, ticket);

            void loader.reload();
            await loading;

            expect(ticket()).toBe(true);
            expect(deps.renderer.shown).toHaveLength(1);
            expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['runs']);
        });

        it('reloads a layer only once the new terrain is there', async () => {
            const runs = new FakeMapLayer('runs');
            const deps = { ...setup(), layers: [runs] };
            const loader = new RegionLoader(deps);
            await loader.load({ bbox });

            const reloading = loader.reload();
            await Promise.all([reloading, loader.reloadLayer('runs')]);

            expect(deps.geometry.builds.at(-1)!.model).toBe(deps.renderer.shown[1]!.model);
            expect(deps.renderer.layers.at(-1)!.id).toBe('runs');
        });
    });

    it('reports layers whose geometry cannot be built', async () => {
        const deps = { ...setup(), layers: [new FakeMapLayer('runs', 'Runs')] };
        deps.geometry.failWith = new Error('worker crashed');

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.layers).toEqual([]);
        expect(deps.status.events.at(-1)).toBe('error:Runs unavailable: worker crashed');
    });

    it('draws the layers in their order, also when a later one is urgent or one is shown again (ADR-0045)', async () => {
        const water = new FakeMapLayer('water');
        const runs = new FakeMapLayer('runs');
        runs.urgent = true;
        const deps = { ...setup(), layers: [water, runs] };
        const loader = new RegionLoader(deps);

        await loader.load({ bbox });
        await loader.reloadLayer('water');

        expect(deps.geometry.builds.map(({ urgent }) => urgent)).toEqual([false, true, false]);
        expect(Object.fromEntries(deps.renderer.drawOrders)).toEqual({ water: 0, runs: 1 });
    });

    it('aborts the geometry builds of a superseded selection', async () => {
        const deps = { ...setup(), layers: [new FakeMapLayer('runs')] };
        const loader = new RegionLoader(deps);

        await loader.load({ bbox });
        const signal = deps.geometry.builds[0]?.signal;
        expect(signal?.aborted).toBe(false);
        loader.begin();

        expect(signal?.aborted).toBe(true);
    });

    it('skips layers that have nothing for the region', async () => {
        const layer = new FakeMapLayer('runs');
        layer.outcome = undefined;
        const deps = { ...setup(), layers: [layer] };

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.layers).toEqual([]);
        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain', 'done:model']);
    });

    it('keeps the terrain and the other layers when one layer fails to load', async () => {
        const failing = new FakeMapLayer('runs', 'Runs');
        failing.outcome = Promise.reject(new Error('offline'));
        const buildings = new FakeMapLayer('buildings');
        const deps = { ...setup(), layers: [failing, buildings] };

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.shown).toHaveLength(1);
        expect(deps.renderer.layers.map(({ id }) => id)).toEqual(['buildings']);
        expect(deps.status.events.at(-1)).toBe('error:Runs unavailable: offline');
    });

    it('shows the loading subject of a layer while it loads and builds, also when it fails', async () => {
        const runs = new FakeMapLayer('runs', 'Runs');
        runs.loadingSubject = 'runs';
        const failing = new FakeMapLayer('runs-2', 'Runs');
        failing.loadingSubject = 'runs';
        failing.outcome = Promise.reject(new Error('offline'));
        const deps = { ...setup(), layers: [runs, failing] };

        await new RegionLoader(deps).load({ bbox });

        expect(deps.status.events).toEqual([
            'loading:terrain',
            'loading:model',
            'done:terrain',
            'done:model',
            'loading:runs',
            'loading:runs',
            'error:Runs unavailable: offline',
            'done:runs',
            'done:runs',
        ]);
    });

    it('drops the layers when the terrain fails', async () => {
        const layer = new FakeMapLayer('runs');
        layer.outcome = Promise.reject(new Error('offline'));
        const deps = { ...setup(), layers: [layer] };
        deps.terrain.failWith = new Error('Region too large');

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.layers).toEqual([]);
        expect(deps.status.events).toEqual(['loading:terrain', 'error:Region too large', 'done:terrain']);
    });

    it('drops the layers of a superseded selection', async () => {
        const layer = new FakeMapLayer('runs');
        const deps = { ...setup(), layers: [layer] };
        const loader = new RegionLoader(deps);
        const ticket = loader.begin();
        let superseded = false;
        layer.outcome = Promise.resolve('runs data').then((attribution) => {
            superseded = true;
            loader.begin();
            return attribution;
        });

        await loader.load({ bbox }, ticket);

        expect(superseded).toBe(true);
        expect(deps.renderer.layers).toEqual([]);
    });
});
