import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';
import { CatalogNotReadyError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthSource, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

function setup(...sources: FakeSnowDepthSource[]): CollectSnowDepthsUseCase {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ id: 'a', name: 'Damüls' })] });
    return new CollectSnowDepthsUseCase(index, sources, new FakeLogger());
}

describe('CollectSnowDepthsUseCase (ADR-0055)', () => {
    it('reads all networks and names those that failed', async () => {
        const useCase = setup(
            new FakeSnowDepthSource('one', [measurement(), measurement({ stationId: '2' })]),
            new FakeSnowDepthSource('two', new Error('down')),
            new FakeSnowDepthSource('three', [measurement()])
        );
        expect(await useCase.execute()).toEqual({ stations: 3, failed: ['two'] });
    });

    it('reads only the given networks', async () => {
        const one = new FakeSnowDepthSource('one', []);
        const two = new FakeSnowDepthSource('two', []);
        await setup(one, two).execute(['two']);
        expect([one.calls, two.calls]).toEqual([0, 1]);
    });

    it('needs the ski areas', async () => {
        await expect(new CollectSnowDepthsUseCase(new SkiAreaIndex(), [], new FakeLogger()).execute()).rejects.toThrow(
            CatalogNotReadyError
        );
    });
});
