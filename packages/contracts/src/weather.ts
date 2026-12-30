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
    /** Measured in the upper half of the ski area's elevation range or at least at the height of its runs. */
    mountain?: SnowMeasurementDto;
    /** Measured below. */
    valley?: SnowMeasurementDto;
}

/** Response of `GET /api/v1/ski-areas/{id}/snow-depth` (FR-WEATHER-002). */
export interface SnowDepthDto {
    /** Of the station that stands for the ski area, on the mountain if possible, and then of one in the valley; empty without a suitable station. */
    measurements: SnowMeasurementDto[];
}

/** How probable enough natural snow for skiing is (FR-SNOW-001), from the past winters. */
export interface SnowReliabilityDto {
    /** Percentage of the days from December to March on which at least 70 % of the runs have at least 30 cm of natural snow. */
    snowDaysPercent: number;
    /** The same for December, January, February and March. */
    monthsPercent: [december: number, january: number, february: number, march: number];
    /** 70 % of the length of the runs lie above this height, for which it was estimated. */
    elevationM: number;
}

export interface SnowStationDto {
    station: string;
    elevationM: number;
    /** From the centre of the ski area's lifts. */
    distanceKm: number;
    provider: WeatherProviderDto;
}

/** The snow depth in a ski area by day from `startsOn`, at the first station of `SnowDepthDto` if there is one. */
export interface SnowSeasonDto extends SnowStationDto {
    /** First day of the current season, or of the last one between two seasons: `2026-11-01`. */
    startsOn: string;
    /** Until now; null for days without a value. */
    currentCm: (number | null)[];
    /** Of the past winters, one value per day until the end of April; missing if there are too few of them. */
    usual?: {
        medianCm: number[];
        /** Six of ten winters lie between `lowCm` and `highCm`. */
        lowCm: number[];
        highCm: number[];
        /** `2016/17` */
        firstWinter: string;
        lastWinter: string;
        /** The comparable station where they were measured, if not at the same one. */
        substitute?: SnowStationDto;
    };
}

/** Response of `GET /api/v1/ski-areas/{id}/snow-season` (FR-SNOW-004). */
export interface SnowSeasonResponseDto {
    /** Missing without a suitable station. */
    season?: SnowSeasonDto;
}

/** The temperature of the free air at a height above sea level. */
export interface AirTemperatureDto {
    elevationM: number;
    celsius: number;
}

export interface ForecastDayDto {
    /** `2026-12-24`, local to the ski area. */
    date: string;
    /** New snow at each of `elevationsM`. */
    snowfallCm: number[];
    /** Rain at each of `elevationsM`, without the snow. */
    rainMm: number[];
    /** Means of the hours from 8:00 to 16:00; missing if unknown. */
    cloudCoverPercent?: number;
    freezingLevelM?: number;
    /** Of the same hours, the lowest first, linear in between; missing if unknown. */
    temperatures?: AirTemperatureDto[];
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
