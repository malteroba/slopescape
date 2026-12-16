import { describe, expect, it } from 'vitest';
import { PreviewBusStopUseCase } from '@/application/usecases/preview-bus-stop-use-case';
import { FakeSceneRenderer } from '~/fakes/fake-ports';

describe('PreviewBusStopUseCase (FR-FEAT-020)', () => {
    it('shows the flag of the hovered stop, or none', () => {
        const renderer = new FakeSceneRenderer();
        const useCase = new PreviewBusStopUseCase(renderer);

        useCase.execute('transport-node/1');
        useCase.execute(undefined);

        expect(renderer.previewedStops).toEqual(['transport-node/1', undefined]);
    });
});
