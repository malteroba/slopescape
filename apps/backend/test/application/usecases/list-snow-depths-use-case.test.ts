import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { ListSkiAreasUseCase } from '@/application/usecases/list-ski-areas-use-case';
import { ListSnowDepthsUseCase } from '@/application/usecases/list-snow-depths-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { CatalogNotReadyError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthSource, FakeSnowDepthStore, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

const statistics = { runLengthKm: { easy: 2 }, minElevationM: 1000, maxElevationM: 2000 };

describe('ListSnowDepthsUseCase (FR-SEARCH-015)', () => {
    it('gives mountain and valley of each ski area that has a station, and keeps that for some minutes', () => {
        const index = new SkiAreaIndex();
        const far = skiArea({
            id: 'far',
            name: 'Far',
            anchor: { lon: 13, lat: 47 },
            region: BoundingBox.create(12.9, 46.9, 13.1, 47.1),
            statistics,
        });
        index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ id: 'a', name: 'Damüls', statistics }), far] });
        const store = new FakeSnowDepthStore();
        store.save('one', [measurement({ station: 'low', elevationM: 1200 }), measurement({ station: 'high' })], NOW);
        let now = NOW.getTime();
        const useCase = new ListSnowDepthsUseCase(
            index,
            new ListSkiAreasUseCase(index),
            [new FakeSnowDepthSource('one', [])],
            store,
            new FakeLogger(),
            () => now
        );
        const stations = (): unknown[] =>
            [...useCase.execute()].map(([id, { mountain, valley }]) => [id, mountain?.station, valley?.station]);

        expect(stations()).toEqual([['a', 'high', 'low']]);
        store.save('one', [], NOW);
        expect(stations()).toHaveLength(1);
        now += 5 * 60 * 1000;
        expect(stations()).toEqual([]);
    });

    it('does without snow depths if they cannot be read', () => {
        const index = new SkiAreaIndex();
        index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ id: 'a', name: 'Damüls', statistics })] });
        const store = {
            findLatest: () => {
                throw new Error('disk error');
            },
        };
        const networks = [new FakeSnowDepthSource('one', [])];
        expect(new ListSnowDepthsUseCase(index, new ListSkiAreasUseCase(index), networks, store, new FakeLogger()).execute().size).toBe(0);
    });

    it('needs the ski areas', () => {
        const index = new SkiAreaIndex();
        const useCase = new ListSnowDepthsUseCase(index, new ListSkiAreasUseCase(index), [], new FakeSnowDepthStore(), new FakeLogger());
        expect(() => useCase.execute()).toThrow(CatalogNotReadyError);
    });
});
