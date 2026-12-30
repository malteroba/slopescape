import { PROBLEM_TYPE_BASE, type ProblemDto, type ProblemTypeSuffix } from '@slopescape/contracts';
import {
    CatalogNotReadyError,
    ElevationDataUnavailableError,
    InvalidBoundingBoxError,
    LayerUnavailableError,
    MapTileNotFoundError,
    RegionTooLargeError,
    SkiAreaNotFoundError,
    SnowRatingsNotReadyError,
    TextureUnavailableError,
    WeatherUnavailableError,
} from '@/domain/errors';

const problem = (suffix: ProblemTypeSuffix, title: string, status: number, detail?: string): ProblemDto => ({
    type: PROBLEM_TYPE_BASE + suffix,
    title,
    status,
    ...(detail === undefined ? {} : { detail }),
});

export class RequestValidationError extends Error {}

/** The API key of an operator's endpoint is missing or wrong. */
export class UnauthorizedError extends Error {}

export function toProblem(error: unknown): ProblemDto {
    if (error instanceof InvalidBoundingBoxError || error instanceof RequestValidationError) {
        return problem('invalid-bbox', 'Invalid request', 400, error.message);
    }
    if (error instanceof UnauthorizedError) {
        return problem('unauthorized', 'Unauthorized', 401, error.message);
    }
    if (error instanceof RegionTooLargeError) {
        return problem('region-too-large', 'Region too large', 422, error.message);
    }
    if (error instanceof ElevationDataUnavailableError) {
        return problem('elevation-unavailable', 'Elevation data unavailable', 502, error.message);
    }
    if (error instanceof TextureUnavailableError) {
        return problem('texture-unavailable', 'Texture unavailable', 502, error.message);
    }
    if (error instanceof LayerUnavailableError) {
        return problem('layer-unavailable', 'Map layer unavailable', 502, error.message);
    }
    if (error instanceof WeatherUnavailableError) {
        return problem('weather-unavailable', 'Weather data unavailable', 502, error.message);
    }
    if (error instanceof SkiAreaNotFoundError) {
        return problem('ski-area-not-found', 'Ski area not found', 404, error.message);
    }
    if (error instanceof MapTileNotFoundError) {
        return problem('map-tile-not-found', 'Map tile not found', 404, error.message);
    }
    if (error instanceof CatalogNotReadyError) {
        return problem('catalog-not-ready', 'Ski-area catalog not ready', 503, error.message);
    }
    if (error instanceof SnowRatingsNotReadyError) {
        return problem('snow-ratings-not-ready', 'Snow ratings not ready', 503, error.message);
    }
    return problem('internal', 'Internal server error', 500);
}
