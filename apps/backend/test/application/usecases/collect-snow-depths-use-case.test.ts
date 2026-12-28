import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { CollectSnowDepthsUseCase } from '@/application/usecases/collect-snow-depths-use-case';
import { CatalogNotReadyError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthSource, FakeSnowDepthStore, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

function setup(...sources: FakeSnowDepthSource[]): {
    store: FakeSnowDepthStore;
    collectAt: (time: string) => ReturnType<CollectSnowDepthsUseCase['execute']>;
} {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: new Date(), areas: [skiArea({ id: 'a', name: 'Damüls' })] });
    const store = new FakeSnowDepthStore();
    let now = 0;
    const useCase = new CollectSnowDepthsUseCase(index, sources, store, new FakeLogger(), () => now);
    return {
        store,
        collectAt: (time) => {
            now = Date.parse(`2026-12-${time}:00Z`);
            return useCase.execute();
        },
    };
}

describe('CollectSnowDepthsUseCase (ADR-0055)', () => {
    it('stores all networks and names those that failed', async () => {
        const { collectAt, store } = setup(
            new FakeSnowDepthSource('one', [measurement(), measurement({ stationId: '2' })]),
            new FakeSnowDepthSource('two', new Error('down'))
        );
        expect(await collectAt('24T12:00')).toEqual({ networks: ['one', 'two'], stations: 2, failed: ['two'] });
        expect(store.collectedAt('one')).toEqual(new Date('2026-12-24T12:00:00Z'));
        expect(store.collectedAt('two')).toBeUndefined();
    });

    it('stores no impossible values', async () => {
        const { collectAt, store } = setup(
            new FakeSnowDepthSource('one', [
                measurement({ station: 'good' }),
                measurement({ station: 'negative', depthCm: -1 }),
                measurement({ station: 'too deep', depthCm: 4000 }),
                measurement({ station: 'future', measuredAt: new Date('2026-12-25T12:00:00Z') }),
            ])
        );
        await collectAt('24T12:00');
        expect(store.findLatest('one').map(({ station }) => station)).toEqual(['good']);
    });

    it('reads networks with hourly values every three hours, the others once a day', async () => {
        const hourly = new FakeSnowDepthSource('hourly', []);
        const daily = new FakeSnowDepthSource('daily', []);
        daily.publishes = 'daily';
        const { collectAt } = setup(hourly, daily);

        expect((await collectAt('24T10:30')).networks).toEqual(['hourly', 'daily']);
        expect((await collectAt('24T10:59')).networks).toEqual([]);
        expect((await collectAt('24T11:00')).networks).toEqual(['hourly', 'daily']);
        expect((await collectAt('24T13:59')).networks).toEqual([]);
        expect((await collectAt('24T14:00')).networks).toEqual(['hourly']);
        expect((await collectAt('25T11:00')).networks).toEqual(['hourly', 'daily']);
    });

    it('leaves a network that keeps failing alone until its next time', async () => {
        const daily = new FakeSnowDepthSource('daily', new Error('down'));
        daily.publishes = 'daily';
        const { collectAt } = setup(daily);
        for (const hour of [11, 12, 13, 14, 15, 16]) await collectAt(`24T${hour}:00`);
        expect(daily.calls).toBe(4);
        await collectAt('25T11:00');
        expect(daily.calls).toBe(5);
    });

    it('needs the ski areas', async () => {
        const useCase = new CollectSnowDepthsUseCase(new SkiAreaIndex(), [], new FakeSnowDepthStore(), new FakeLogger());
        await expect(useCase.execute()).rejects.toThrow(CatalogNotReadyError);
    });
});
