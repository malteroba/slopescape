import type { UnitSystem } from '@/domain/shared/units';
import type { AirTemperature, ForecastDay } from '@/domain/ski-areas/weather';

export type TemperatureLegend =
    | { state: 'loading' }
    | { state: 'failed' }
    /** No temperatures are known for this region. */
    | { state: 'empty' }
    | ReadyTemperatureLegend;

export type TemperatureDay = ForecastDay & { temperatures: readonly AirTemperature[] };

export interface ReadyTemperatureLegend {
    state: 'ready';
    /** To choose from. */
    days: readonly TemperatureDay[];
    /** The shown one. */
    day: TemperatureDay;
    /** The date in the ski area. */
    today: string;
    /** Of the terrain. */
    minElevationM: number;
    maxElevationM: number;
    units: UnitSystem;
}

/** Legend of the temperatures on the terrain, where the day is chosen (FR-TEX-008). */
export interface TemperatureView {
    show(legend: TemperatureLegend): void;
    hide(): void;
}
