import type { GeoPoint } from '@/domain/bounding-box';
import type { WeatherProvider } from '@/domain/snow-depth';
import type { PointForecast } from '@/domain/weather-forecast';

export interface WeatherForecastSource {
    readonly attribution: string;
    readonly provider: WeatherProvider;
    /** The next seven days, today first, at each elevation; without any at the elevation of the ground there. */
    read(point: GeoPoint, elevationsM: readonly number[]): Promise<PointForecast[]>;
}
