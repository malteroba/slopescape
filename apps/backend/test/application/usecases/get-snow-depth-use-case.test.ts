import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { CatalogNotReadyError, SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import { FakeSnowDepthSource, FakeSnowDepthStore, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

const network = (id: string, coverage?: BoundingBox): FakeSnowDepthSource => new FakeSnowDepthSource(id, new Error('not asked'), coverage);

function setup(store: FakeSnowDepthStore, ...networks: FakeSnowDepthSource[]): GetSnowDepthUseCase {
    const index = new SkiAreaIndex();
    index.replace({
        version: 'v1',
        importedAt: NOW,
        areas: [skiArea({ id: 'a', name: 'Damüls', statistics: { runLengthKm: {}, minElevationM: 1100, maxElevationM: 2000 } })],
    });
    return new GetSnowDepthUseCase(index, networks, store, () => NOW.getTime());
}

describe('GetSnowDepthUseCase (FR-WEATHER-002)', () => {
    it('uses the stored values of all networks together, without asking them', () => {
        const store = new FakeSnowDepthStore();
        store.save('one', [measurement({ station: 'low', elevationM: 1200 })], NOW);
        store.save('two', [measurement({ station: 'high' })], NOW);
        const [one, two] = [network('one'), network('two')];

        expect(
            setup(store, one, two)
                .execute('a')
                .map(({ station }) => station)
        ).toEqual(['high', 'low']);
        expect([one.calls, two.calls]).toEqual([0, 0]);
    });

    it('knows that there is no station, also if a network elsewhere was never read', () => {
        const store = new FakeSnowDepthStore();
        store.save('one', [], NOW);
        expect(setup(store, network('one'), network('far', BoundingBox.create(-120, 30, -100, 50))).execute('a')).toEqual([]);
    });

    it('does not claim that there is no station if a network was not read lately', () => {
        const store = new FakeSnowDepthStore();
        store.save('one', [], NOW);
        expect(() => setup(store, network('one'), network('never')).execute('a')).toThrow(WeatherUnavailableError);
        store.save('one', [], new Date('2026-12-21T12:00:00Z'));
        expect(() => setup(store, network('one')).execute('a')).toThrow(WeatherUnavailableError);
    });

    it('rejects unknown ski areas and an empty catalog', () => {
        const store = new FakeSnowDepthStore();
        expect(() => setup(store).execute('b')).toThrow(SkiAreaNotFoundError);
        expect(() => new GetSnowDepthUseCase(new SkiAreaIndex(), [], store).execute('a')).toThrow(CatalogNotReadyError);
    });
});
