import { describe, expect, it } from 'vitest';
import type { SnowDepthStore } from '@/application/ports/snow-depth-store';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { CatalogNotReadyError, SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthSource, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

type Store = Pick<SnowDepthStore, 'findLatest'>;
const EMPTY: Store = { findLatest: () => [] };

const setup = (...sources: FakeSnowDepthSource[]): GetSnowDepthUseCase => setupWith(EMPTY, ...sources);

function setupWith(store: Store, ...sources: FakeSnowDepthSource[]): GetSnowDepthUseCase {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ id: 'a', name: 'Damüls' })] });
    return new GetSnowDepthUseCase(index, sources, store, new FakeLogger(), () => NOW.getTime(), 20);
}

describe('GetSnowDepthUseCase (FR-WEATHER-002)', () => {
    it('uses the stations of all networks together', async () => {
        const one = new FakeSnowDepthSource('one', [measurement({ station: 'low', elevationM: 1200 })]);
        const two = new FakeSnowDepthSource('two', [measurement({ station: 'high' })]);
        const useCase = setup(one, two);

        expect((await useCase.execute('a')).map(({ station }) => station)).toEqual(['high', 'low']);
    });

    it('does not ask networks elsewhere', async () => {
        const far = new FakeSnowDepthSource('far', [measurement()], BoundingBox.create(-120, 30, -100, 50));
        expect(await setup(far).execute('a')).toEqual([]);
        expect(far.calls).toBe(0);
    });

    it('does without a failed network if another one has a station', async () => {
        const failed = new FakeSnowDepthSource('failed', new Error('down'));
        expect(await setup(failed, new FakeSnowDepthSource('ok', [measurement()])).execute('a')).toHaveLength(1);
    });

    it('does not claim that there is no station if a network failed', async () => {
        const failed = new FakeSnowDepthSource('failed', new Error('down'));
        await expect(setup(failed, new FakeSnowDepthSource('ok', [])).execute('a')).rejects.toThrow(WeatherUnavailableError);
    });

    it('does not wait for a slow network', async () => {
        const slow = new FakeSnowDepthSource('slow', []);
        slow.readLatest = () => new Promise(() => undefined);
        expect(await setup(slow, new FakeSnowDepthSource('ok', [measurement()])).execute('a')).toHaveLength(1);
        await expect(setup(slow).execute('a')).rejects.toThrow(WeatherUnavailableError);
    });

    it('uses the stored values of a failed or slow network, and only of that', async () => {
        const slow = new FakeSnowDepthSource('slow', []);
        slow.readLatest = () => new Promise(() => undefined);
        const asked: [string, string][] = [];
        const store: Store = {
            findLatest: (network, _box, since) => {
                asked.push([network, since.toISOString()]);
                return network === 'failed' ? [measurement({ station: 'stored' })] : [];
            },
        };
        const failed = new FakeSnowDepthSource('failed', new Error('down'));
        const found = await setupWith(store, failed, slow, new FakeSnowDepthSource('ok', [])).execute('a');

        expect(found.map(({ station }) => station)).toEqual(['stored']);
        expect(asked).toEqual([
            ['failed', '2026-12-22T06:00:00.000Z'],
            ['slow', '2026-12-22T06:00:00.000Z'],
        ]);
    });

    it('reports the failed network if the stored values cannot be read either', async () => {
        const store: Store = {
            findLatest: () => {
                throw new Error('disk error');
            },
        };
        await expect(setupWith(store, new FakeSnowDepthSource('failed', new Error('down'))).execute('a')).rejects.toThrow(
            WeatherUnavailableError
        );
    });

    it('rejects unknown ski areas and an empty catalog', async () => {
        await expect(setup().execute('b')).rejects.toThrow(SkiAreaNotFoundError);
        await expect(new GetSnowDepthUseCase(new SkiAreaIndex(), [], EMPTY, new FakeLogger()).execute('a')).rejects.toThrow(
            CatalogNotReadyError
        );
    });
});
