import { PROBLEM_TYPE_BASE, type ProblemDto, type ProblemTypeSuffix } from '@skimap/contracts';
import { ElevationDataUnavailableError, InvalidBoundingBoxError, RegionTooLargeError, TextureUnavailableError } from '@/domain/errors';

const problem = (suffix: ProblemTypeSuffix, title: string, status: number, detail?: string): ProblemDto => ({
    type: PROBLEM_TYPE_BASE + suffix,
    title,
    status,
    ...(detail === undefined ? {} : { detail }),
});

export class RequestValidationError extends Error {}

export function toProblem(error: unknown): ProblemDto {
    if (error instanceof InvalidBoundingBoxError || error instanceof RequestValidationError) {
        return problem('invalid-bbox', 'Invalid request', 400, error.message);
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
    return problem('internal', 'Internal server error', 500);
}
