import type { ProblemDto } from '@slopescape/contracts';
import type { BBox } from '@/domain/geo';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export const bboxParam = (bbox: BBox): string => [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].join(',');

/** Human-readable message of a failed request, taken from its problem+json body if present. */
export async function problemMessage(response: Response, subject: string): Promise<string> {
    try {
        const problem = (await response.json()) as ProblemDto;
        return problem.detail ?? problem.title;
    } catch {
        return `${subject} request failed with HTTP ${response.status}`;
    }
}
