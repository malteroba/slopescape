import { describe, expect, it } from 'vitest';
import { ViewerState } from '@/application/services/viewer-state';
import { RememberViewUseCase } from '@/application/usecases/remember-view-use-case';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';
import { FakeViewStore, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const view = { cameraPosition: { x: 1, y: 2, z: 3 }, target: { x: 0, y: 0, z: 0 } };

describe('RememberViewUseCase (FR-CAM-007)', () => {
    it('does nothing while no terrain is loaded', () => {
        const store = new FakeViewStore();

        new RememberViewUseCase(new ViewerState(), store).execute(view);

        expect(store.saved).toEqual([]);
    });

    it('saves the view for the region of the current terrain', () => {
        const state = new ViewerState();
        const store = new FakeViewStore();
        const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
        state.setTerrain({ bbox, model, initialView: initialViewFor(model), attribution: 'a' });

        new RememberViewUseCase(state, store).execute(view);

        expect(store.saved).toEqual([{ bbox, view }]);
    });
});
