import { describe, expect, it } from 'vitest';
import { SkiAreaIndex } from '@/application/services/ski-area-index';
import { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import { SkiAreaNotFoundError, WeatherUnavailableError } from '@/domain/errors';
import { FakeLogger } from '~/fakes/fake-logger';
import { FakeForecastSource, NOW } from '~/fakes/fake-weather';
import { skiArea } from '~/fakes/ski-area-fixtures';

function setup(): { source: FakeForecastSource; clock: { now: number }; useCase: GetWeatherForecastUseCase } {
    const index = new SkiAreaIndex();
    const statistics = { runLengthKm: {}, minElevationM: 700, maxElevationM: 2000 };
    index.replace({ version: 'v1', importedAt: NOW, areas: [skiArea({ id: 'a', name: 'Damüls', statistics })] });
    const source = new FakeForecastSource();
    const clock = { now: NOW.getTime() };
    return { source, clock, useCase: new GetWeatherForecastUseCase(index, source, new FakeLogger(), () => clock.now) };
}

describe('GetWeatherForecastUseCase (FR-WEATHER-001)', () => {
    it('asks once for the top and the base', async () => {
        const { source, useCase } = setup();
        const forecast = await useCase.execute('a');
        await useCase.execute('a');

        expect(source.asked).toEqual([[2000, 700]]);
        expect(forecast).toEqual({
            elevationsM: [2000, 700],
            days: [
                {
                    date: '2026-12-24',
                    snowfallCm: [12.34, 6.17],
                    rainMm: [0, 1.26],
                    cloudCoverPercent: 80,
                    freezingLevelM: 1500.4,
                    temperatures: [
                        { elevationM: 800.4, celsius: 4.56 },
                        { elevationM: 1500.4, celsius: 0 },
                        { elevationM: 3000, celsius: -10 },
                    ],
                },
            ],
            updatedAt: NOW,
            provider: source.provider,
        });
    });

    it('tries again after a failure', async () => {
        const { source, clock, useCase } = setup();
        source.error = new Error('HTTP 429');
        await expect(useCase.execute('a')).rejects.toThrow(WeatherUnavailableError);
        source.error = undefined;
        clock.now += 60_000;
        expect((await useCase.execute('a')).days).toHaveLength(1);
    });

    it('rejects unknown ski areas', async () => {
        await expect(setup().useCase.execute('b')).rejects.toThrow(SkiAreaNotFoundError);
    });
});
