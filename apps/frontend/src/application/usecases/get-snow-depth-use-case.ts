import type { WeatherRepository } from '@/application/ports/weather-repository';
import type { SnowMeasurement } from '@/domain/ski-areas/weather';

/** The snow depth measured near a ski area (FR-WEATHER-002). */
export class GetSnowDepthUseCase {
    constructor(private readonly repository: Pick<WeatherRepository, 'snowDepth'>) {}

    execute(skiAreaId: string): Promise<SnowMeasurement[]> {
        return this.repository.snowDepth(skiAreaId);
    }
}
