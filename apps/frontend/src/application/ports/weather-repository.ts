import type { SnowMeasurement, WeatherForecast } from '@/domain/ski-areas/weather';

/** Weather of a ski area by its ID (backend `GET /api/v1/ski-areas/{id}/forecast` and `/snow-depth`). */
export interface WeatherRepository {
    forecast(skiAreaId: string): Promise<WeatherForecast>;
    /** The highest station first; empty without a suitable one. */
    snowDepth(skiAreaId: string): Promise<SnowMeasurement[]>;
}
