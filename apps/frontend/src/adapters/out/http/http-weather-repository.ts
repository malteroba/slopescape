import type { SnowDepthDto, WeatherForecastDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { WeatherRepository } from '@/application/ports/weather-repository';
import type { SnowMeasurement, WeatherForecast } from '@/domain/weather';

export class HttpWeatherRepository implements WeatherRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async forecast(skiAreaId: string): Promise<WeatherForecast> {
        const dto = await this.read<WeatherForecastDto>(skiAreaId, 'forecast', 'Weather forecast');
        return { ...dto, updatedAt: new Date(dto.updatedAt) };
    }

    async snowDepth(skiAreaId: string): Promise<SnowMeasurement[]> {
        const { measurements } = await this.read<SnowDepthDto>(skiAreaId, 'snow-depth', 'Snow depth');
        return measurements.map((dto) => ({ ...dto, measuredAt: new Date(dto.measuredAt) }));
    }

    private async read<T>(skiAreaId: string, path: string, subject: string): Promise<T> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/ski-areas/${encodeURIComponent(skiAreaId)}/${path}`);
        if (!response.ok) throw new Error(await problemMessage(response, subject));
        return (await response.json()) as T;
    }
}
