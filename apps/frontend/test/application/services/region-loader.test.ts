import { describe, expect, it } from 'vitest';
import { RegionLoader } from '@/application/services/region-loader';
import { ViewerState } from '@/application/services/viewer-state';
import type { SkiAreaFeatures } from '@/domain/ski-feature';
import { FakeAttributionView, FakeSceneRenderer, FakeStatusView, FakeTerrainRepository } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

function setup(): {
    terrain: FakeTerrainRepository;
    renderer: FakeSceneRenderer;
    status: FakeStatusView;
    attributions: FakeAttributionView;
    state: ViewerState;
    painter: { paints: number; paint: () => Promise<void> };
} {
    return {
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
    it('loads terrain, renders it, stores the initial view and shows the attribution', async () => {
        const deps = setup();

        await new RegionLoader(deps, { maxGridSize: 256 }).load(bbox);

        expect(deps.terrain.requests).toEqual([{ bbox, maxSize: 256 }]);
        expect(deps.renderer.shown).toHaveLength(1);
        expect(deps.state.initialView).toBe(deps.renderer.shown[0]!.view);
        expect(deps.attributions.shown).toEqual([['fake attribution']]);
        expect(deps.state.terrain).toMatchObject({ bbox, attribution: 'fake attribution' });
        expect(deps.status.events).toEqual(['loading:terrain', 'hidden']);
        expect(deps.painter.paints).toBe(1);
    });

    it('reports loading errors without rendering', async () => {
        const deps = setup();
        deps.terrain.failWith = new Error('Region too large');

        await new RegionLoader(deps).load(bbox);

        expect(deps.renderer.shown).toHaveLength(0);
        expect(deps.state.initialView).toBeUndefined();
        expect(deps.status.events).toEqual(['loading:terrain', 'error:Region too large']);
        expect(deps.painter.paints).toBe(0);
    });

    it('drops the result of a superseded selection', async () => {
        const deps = setup();
        const loader = new RegionLoader(deps);
        const stale = loader.begin();
        loader.begin();

        await loader.load(bbox, stale);

        expect(deps.renderer.shown).toHaveLength(0);
        expect(deps.state.terrain).toBeUndefined();
        expect(deps.status.events).toEqual(['loading:terrain']);
        expect(deps.painter.paints).toBe(0);
    });

    it('does not report errors of a superseded selection', async () => {
        const deps = setup();
        deps.terrain.failWith = new Error('Region too large');
        const loader = new RegionLoader(deps);
        const stale = loader.begin();
        loader.begin();

        await loader.load(bbox, stale);

        expect(deps.status.events).toEqual(['loading:terrain']);
    });

    const features: SkiAreaFeatures = {
        attribution: 'ski data',
        features: [
            {
                kind: 'run',
                uses: ['downhill'],
                difficulty: 'easy',
                isArea: false,
                lines: [
                    [
                        { lon: 9.85, lat: 47.3 },
                        { lon: 9.9, lat: 47.3 },
                    ],
                ],
            },
            {
                kind: 'lift',
                liftType: 'chair_lift',
                lines: [
                    [
                        { lon: 9.86, lat: 47.31 },
                        { lon: 9.88, lat: 47.33 },
                    ],
                ],
            },
        ],
    };

    it('shows lifts and runs on the terrain and adds their attribution', async () => {
        const deps = setup();

        await new RegionLoader(deps).load(bbox, undefined, Promise.resolve(features));

        const { lines, surfaces } = deps.renderer.features[0]!;
        expect(lines.filter((layer) => layer.positions.length > 0)).toHaveLength(2);
        expect(surfaces.some((surface) => surface.positions.length > 0)).toBe(true);
        expect(deps.attributions.shown.at(-1)).toEqual(['fake attribution', 'ski data']);
        expect(deps.state.attributions).toEqual(['fake attribution', 'ski data']);
    });

    it('keeps the terrain when lifts and runs fail to load', async () => {
        const deps = setup();

        await new RegionLoader(deps).load(bbox, undefined, Promise.reject(new Error('offline')));

        expect(deps.renderer.shown).toHaveLength(1);
        expect(deps.renderer.features).toEqual([]);
        expect(deps.status.events.at(-1)).toBe('error:Lifts and runs unavailable: offline');
    });

    it('drops lifts and runs when the terrain fails', async () => {
        const deps = setup();
        deps.terrain.failWith = new Error('Region too large');

        await new RegionLoader(deps).load(bbox, undefined, Promise.reject(new Error('offline')));

        expect(deps.renderer.features).toEqual([]);
        expect(deps.status.events).toEqual(['loading:terrain', 'error:Region too large']);
    });
});
