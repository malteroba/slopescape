import type { WeatherRepository } from '@/application/ports/weather-repository';
import type { WeatherForecast } from '@/domain/ski-areas/weather';

/** The weather forecast of a ski area (FR-WEATHER-001). */
export class GetWeatherForecastUseCase {
    constructor(private readonly repository: Pick<WeatherRepository, 'forecast'>) {}

    execute(skiAreaId: string): Promise<WeatherForecast> {
        return this.repository.forecast(skiAreaId);
    }
}
