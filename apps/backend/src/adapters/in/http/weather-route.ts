import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SnowDepthDto, SnowSeasonResponseDto, WeatherForecastDto } from '@slopescape/contracts';
import type { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import type { GetSnowSeasonUseCase } from '@/application/usecases/get-snow-season-use-case';
import type { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import type { NearbySnowMeasurement } from '@/domain/snow-depth';
import type { WeatherForecast } from '@/domain/weather-forecast';
import { RequestValidationError } from './problem-mapper';
import { toSnowMeasurementDto } from './snow-measurement-dto';
import { toSnowSeasonDto } from './snow-reliability-dto';

const idParamsSchema = z.object({ id: z.string().min(1).max(100) });

/** Short, as the server keeps the data for a while already. */
const CACHE_CONTROL = 'public, max-age=300';

export interface WeatherUseCases {
    getForecast: GetWeatherForecastUseCase;
    getSnowDepth: GetSnowDepthUseCase;
    getSnowSeason: GetSnowSeasonUseCase;
}

const toSnowDepthDto = (measurements: readonly NearbySnowMeasurement[]): SnowDepthDto => ({
    measurements: measurements.map(toSnowMeasurementDto),
});

function toWeatherForecastDto({ elevationsM, days, updatedAt, provider }: WeatherForecast): WeatherForecastDto {
    return {
        elevationsM: elevationsM.map(Math.round),
        days: days.map(({ date, snowfallCm, rainMm, cloudCoverPercent, freezingLevelM, temperatures }) => ({
            date,
            snowfallCm: snowfallCm.map(round),
            rainMm: rainMm.map(round),
            ...(cloudCoverPercent !== undefined && { cloudCoverPercent: Math.round(cloudCoverPercent) }),
            ...(freezingLevelM !== undefined && { freezingLevelM: Math.round(freezingLevelM) }),
            ...(temperatures && {
                temperatures: temperatures.map(({ elevationM, celsius }) => ({
                    elevationM: Math.round(elevationM),
                    celsius: round(celsius),
                })),
            }),
        })),
        updatedAt: updatedAt.toISOString(),
        provider: { ...provider },
    };
}

/** To one decimal. */
const round = (value: number): number => Math.round(value * 10) / 10;

export function registerWeatherRoutes(app: FastifyInstance, { getForecast, getSnowDepth, getSnowSeason }: WeatherUseCases): void {
    const idOf = (params: unknown): string => {
        const parsed = idParamsSchema.safeParse(params);
        if (!parsed.success) throw new RequestValidationError(z.prettifyError(parsed.error));
        return parsed.data.id;
    };

    app.get('/api/v1/ski-areas/:id/forecast', async (request, reply): Promise<WeatherForecastDto> => {
        const forecast = await getForecast.execute(idOf(request.params));
        void reply.header('Cache-Control', CACHE_CONTROL);
        return toWeatherForecastDto(forecast);
    });

    app.get('/api/v1/ski-areas/:id/snow-depth', async (request, reply): Promise<SnowDepthDto> => {
        const measurements = getSnowDepth.execute(idOf(request.params));
        void reply.header('Cache-Control', CACHE_CONTROL);
        return toSnowDepthDto(measurements);
    });

    app.get('/api/v1/ski-areas/:id/snow-season', async (request, reply): Promise<SnowSeasonResponseDto> => {
        const season = getSnowSeason.execute(idOf(request.params));
        void reply.header('Cache-Control', CACHE_CONTROL);
        return season ? { season: toSnowSeasonDto(season) } : {};
    });
}
