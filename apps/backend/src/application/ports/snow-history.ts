import type { GeoPoint } from '@/domain/bounding-box';
import type { WeatherProvider } from '@/domain/snow-depth';
import type { MonthlySnowDays } from '@/domain/snow-reliability';

/** A measuring station of any network. */
export interface SnowStation {
    /** Of the store, not of the operator. */
    readonly id: number;
    readonly station: string;
    readonly location: GeoPoint;
    readonly elevationM: number;
    readonly provider: WeatherProvider;
}

/** The stored snow depths over the years (ADR-0055). Days are those at the station, `2026-12-28`. */
export interface SnowHistory {
    stations(): SnowStation[];

    /** Changes when the past winters of another network have been imported. */
    archiveVersion(): string;

    /** By month since the day `from`, months without values left out; `minDepthCm` makes a day a snow day. */
    snowDaysByMonth(stationId: number, from: string, minDepthCm: number): MonthlySnowDays[];

    /** Snow depths in cm by day since the day `from`. */
    depthsByDay(stationId: number, from: string): Map<string, number>;
}
