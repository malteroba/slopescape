import type { UnitSystem } from '@/domain/shared/units';
import type { ForecastDay, WeatherProvider } from '@/domain/ski-areas/weather';

export type TemperatureLegend =
    | { state: 'loading' }
    | { state: 'failed' }
    /** No temperatures are known for this region. */
    | { state: 'empty' }
    /** `days` can be chosen, `day` is shown; `today` is the date in the ski area. */
    | { state: 'ready'; days: readonly ForecastDay[]; day: ForecastDay; today: string; provider: WeatherProvider; units: UnitSystem };

/** Legend of the temperatures on the terrain, where the day is chosen (FR-TEX-008). */
export interface TemperatureView {
    show(legend: TemperatureLegend): void;
    hide(): void;
}
