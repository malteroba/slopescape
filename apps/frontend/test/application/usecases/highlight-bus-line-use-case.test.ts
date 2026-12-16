import { describe, expect, it } from 'vitest';
import { HighlightBusLineUseCase } from '@/application/usecases/highlight-bus-line-use-case';
import { FakeSceneRenderer } from '~/fakes/fake-ports';

describe('HighlightBusLineUseCase (FR-FEAT-020)', () => {
    it('shows the chosen bus line of the selected stop, or none', () => {
        const renderer = new FakeSceneRenderer();
        const useCase = new HighlightBusLineUseCase(renderer);

        useCase.execute('line:40');
        useCase.execute(undefined);

        expect(renderer.busLines).toEqual(['line:40', undefined]);
    });
});
