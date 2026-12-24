import { describe, expect, it } from 'vitest';
import { SelectBusStopUseCase } from '@/application/usecases/select-bus-stop-use-case';
import type { FeatureInfo } from '@/domain/feature-info/feature-info';
import { FakeSceneRenderer } from '~/fakes/fake-ports';

const info: FeatureInfo = {
    kind: 'transport',
    icon: 'bus',
    title: 'Uga',
    subtitle: 'Bus stop',
    category: 'Bus stop',
    colors: [0x2e7d32],
    facts: [],
};

describe('SelectBusStopUseCase (FR-FEAT-020)', () => {
    it('selects the stop on the map and shows the line at it', () => {
        const renderer = new FakeSceneRenderer();
        renderer.stopInfo = info;
        const shown: string[] = [];
        const useCase = new SelectBusStopUseCase({ renderer, details: { showBusLine: (i, line) => shown.push(`${i.title} ${line}`) } });

        useCase.execute('transport-node/1', 'line:40');

        expect(renderer.selectedStops).toEqual(['transport-node/1 line:40']);
        expect(shown).toEqual(['Uga line:40']);
    });

    it('leaves the panel when the stop is not shown', () => {
        const renderer = new FakeSceneRenderer();
        const shown: string[] = [];
        new SelectBusStopUseCase({ renderer, details: { showBusLine: () => shown.push('shown') } }).execute('x', 'line:40');

        expect(shown).toEqual([]);
    });
});
