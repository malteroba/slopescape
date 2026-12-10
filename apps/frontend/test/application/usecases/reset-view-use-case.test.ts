import { describe, expect, it } from 'vitest';
import { ViewerState } from '@/application/services/viewer-state';
import { ResetViewUseCase } from '@/application/usecases/reset-view-use-case';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor } from '@/domain/view-state';
import { FakeSceneRenderer, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('ResetViewUseCase', () => {
    it('does nothing while no terrain is loaded', () => {
        const renderer = new FakeSceneRenderer();

        new ResetViewUseCase(new ViewerState(), renderer).execute();

        expect(renderer.views).toEqual([]);
    });

    it('moves the camera back to the initial view of the current terrain', () => {
        const state = new ViewerState();
        const renderer = new FakeSceneRenderer();
        const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
        const view = initialViewFor(model);
        state.setTerrain({ bbox, model, initialView: view, attribution: 'a' });

        new ResetViewUseCase(state, renderer).execute();

        expect(renderer.views).toEqual([view]);
    });
});
