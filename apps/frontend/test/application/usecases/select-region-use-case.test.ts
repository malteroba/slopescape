import { describe, expect, it } from 'vitest';
import { ViewerState } from '@/application/services/viewer-state';
import { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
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

describe('SelectRegionUseCase', () => {
    it('loads terrain, renders it, stores the initial view and shows the attribution', async () => {
        const deps = setup();

        await new SelectRegionUseCase(deps, { maxGridSize: 256 }).execute(bbox);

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

        await new SelectRegionUseCase(deps).execute(bbox);

        expect(deps.renderer.shown).toHaveLength(0);
        expect(deps.state.initialView).toBeUndefined();
        expect(deps.status.events).toEqual(['loading:terrain', 'error:Region too large']);
        expect(deps.painter.paints).toBe(0);
    });
});
