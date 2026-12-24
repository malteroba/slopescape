import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SnowDepthDto, WeatherForecastDto } from '@slopescape/contracts';
import type { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import type { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import type { NearbySnowMeasurement } from '@/domain/snow-depth';
import type { WeatherForecast } from '@/domain/weather-forecast';
import { RequestValidationError } from './problem-mapper';

const idParamsSchema = z.object({ id: z.string().min(1).max(100) });

/** Short, as the server keeps the data for a while already. */
const CACHE_CONTROL = 'public, max-age=300';

export interface WeatherUseCases {
    getForecast: GetWeatherForecastUseCase;
    getSnowDepth: GetSnowDepthUseCase;
}

export function toSnowDepthDto(measurements: readonly NearbySnowMeasurement[]): SnowDepthDto {
    return {
        measurements: measurements.map(({ station, elevationM, distanceKm, depthCm, measuredAt, provider }) => ({
            station,
            elevationM: Math.round(elevationM),
            distanceKm: round(distanceKm),
            depthCm: Math.round(depthCm),
            measuredAt: measuredAt.toISOString(),
            provider: { ...provider },
        })),
    };
}

export function toWeatherForecastDto({ elevationsM, days, updatedAt, provider }: WeatherForecast): WeatherForecastDto {
    return {
        elevationsM: elevationsM.map(Math.round),
        days: days.map(({ date, snowfallCm, cloudCoverPercent, freezingLevelM }) => ({
            date,
            snowfallCm: snowfallCm.map(round),
            ...(cloudCoverPercent !== undefined && { cloudCoverPercent: Math.round(cloudCoverPercent) }),
            ...(freezingLevelM !== undefined && { freezingLevelM: Math.round(freezingLevelM) }),
        })),
        updatedAt: updatedAt.toISOString(),
        provider: { ...provider },
    };
}

/** To one decimal. */
const round = (value: number): number => Math.round(value * 10) / 10;

export function registerWeatherRoutes(app: FastifyInstance, { getForecast, getSnowDepth }: WeatherUseCases): void {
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
        const measurements = await getSnowDepth.execute(idOf(request.params));
        void reply.header('Cache-Control', CACHE_CONTROL);
        return toSnowDepthDto(measurements);
    });
}
