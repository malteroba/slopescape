import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { BoundingBox } from '@/domain/bounding-box';
import { CatalogNotReadyError, SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeSnowDepthSource, NOW, measurement } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

function setup(...sources: FakeSnowDepthSource[]): GetSnowDepthUseCase {
    const index = new SkiAreaIndex();
    index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ id: 'a', name: 'Damüls' })] });
    return new GetSnowDepthUseCase(index, sources, new FakeLogger(), () => NOW.getTime(), 20);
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

    it('rejects unknown ski areas and an empty catalog', async () => {
        await expect(setup().execute('b')).rejects.toThrow(SkiAreaNotFoundError);
        await expect(new GetSnowDepthUseCase(new SkiAreaIndex(), [], new FakeLogger()).execute('a')).rejects.toThrow(CatalogNotReadyError);
    });
});
