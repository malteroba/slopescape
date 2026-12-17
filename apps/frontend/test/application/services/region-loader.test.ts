import { describe, expect, it, vi } from 'vitest';
import type { RegionDataSources } from '@/application/services/region-data';
import { RegionLoader } from '@/application/services/region-loader';
import { ViewerState } from '@/application/services/viewer-state';
import { initialViewFor } from '@/domain/view-state';
import {
    FakeAttributionView,
    FakeLayerGeometryBuilder,
    FakeMapLayer,
    FakeSceneRenderer,
    FakeStatusView,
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
        expect(deps.attributions.shown.at(-1)).toEqual([]);
    });

    it('loads terrain, renders it, stores the initial view and shows the attribution', async () => {
        const deps = setup();

        await new RegionLoader(deps, { maxGridSize: 256 }).load({ bbox });

        expect(deps.terrain.requests).toEqual([{ bbox, maxSize: 256 }]);
        expect(deps.renderer.shown).toHaveLength(1);
        expect(deps.renderer.shown[0]!.view).toEqual(initialViewFor(deps.renderer.shown[0]!.model));
        expect(deps.attributions.shown).toEqual([['fake attribution']]);
        expect(deps.state.terrain).toMatchObject({ bbox, attribution: 'fake attribution' });
        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain', 'done:model']);
        expect(deps.painter.paints).toBe(1);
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

    it('reports loading errors without rendering', async () => {
        const deps = setup();
        deps.terrain.failWith = new Error('Region too large');

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.shown).toHaveLength(0);
        expect(deps.state.terrain).toBeUndefined();
        expect(deps.status.events).toEqual(['loading:terrain', 'error:Region too large', 'done:terrain']);
        expect(deps.painter.paints).toBe(0);
    });

    it('builds the 3D model as a step of its own, ended only once a renderer that is still loading shows the terrain (FR-SEARCH-015)', async () => {
        const deps = setup();
        let show: () => void = () => undefined;
        deps.renderer.showTerrain = (model, view): Promise<void> =>
            new Promise((resolve) => {
                show = (): void => {
                    deps.renderer.shown.push({ model, view });
                    resolve();
                };
            });
        const loading = new RegionLoader(deps).load({ bbox });
        await vi.waitFor(() => expect(deps.state.terrain).toBeDefined());

        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain']);
        show();
        await loading;
        expect(deps.status.events).toEqual(['loading:terrain', 'loading:model', 'done:terrain', 'done:model']);
        expect(deps.attributions.shown.at(-1)).toContain('fake attribution');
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
        expect(deps.state.attributions).toEqual(['fake attribution', 'runs data', 'buildings data']);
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

    it('reports layers whose geometry cannot be built', async () => {
        const deps = { ...setup(), layers: [new FakeMapLayer('runs', 'Runs')] };
        deps.geometry.failWith = new Error('worker crashed');

        await new RegionLoader(deps).load({ bbox });

        expect(deps.renderer.layers).toEqual([]);
        expect(deps.status.events.at(-1)).toBe('error:Runs unavailable: worker crashed');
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
