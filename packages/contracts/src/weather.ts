/** Who the data comes from, to be named and linked next to it. */
export interface WeatherProviderDto {
    name: string;
    url: string;
}

export interface SnowMeasurementDto {
    station: string;
    elevationM: number;
    /** From the centre of the ski area's lifts. */
    distanceKm: number;
    depthCm: number;
    /** ISO 8601, UTC. */
    measuredAt: string;
    provider: WeatherProviderDto;
}

/** At least one of both. */
export interface SnowDepthsDto {
    /** Measured in the upper half of the ski area's elevation range. */
    mountain?: SnowMeasurementDto;
    /** Measured in the lower half. */
    valley?: SnowMeasurementDto;
}

/** Response of `GET /api/v1/ski-areas/{id}/snow-depth` (FR-WEATHER-002). */
export interface SnowDepthDto {
    /** At most two, the highest first; empty if there is no suitable station. */
    measurements: SnowMeasurementDto[];
}

export interface ForecastDayDto {
    /** `2026-12-24`, local to the ski area. */
    date: string;
    /** New snow at each of `elevationsM`. */
    snowfallCm: number[];
    /** Means of the hours from 8:00 to 16:00; missing if unknown. */
    cloudCoverPercent?: number;
    freezingLevelM?: number;
}

/** Response of `GET /api/v1/ski-areas/{id}/forecast` (FR-WEATHER-001). */
export interface WeatherForecastDto {
    /** The highest and the lowest point of the ski area, or only one if they are close or unknown. */
    elevationsM: number[];
    /** Seven days, today first. */
    days: ForecastDayDto[];
    /** ISO 8601, UTC. */
    updatedAt: string;
    provider: WeatherProviderDto;
}
