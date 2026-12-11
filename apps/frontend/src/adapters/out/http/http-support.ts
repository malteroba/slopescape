import type { ProblemDto } from '@slopescape/contracts';
import type { BBox } from '@/domain/geo';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export const bboxParam = (bbox: BBox): string => [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat].join(',');

/**
 * Keeps the result of the last request, so that several consumers of the same region (texture, layers) share one
 * fetch; a failed request is forgotten so that it can be retried.
 */
export class LastRequestCache<T> {
    private last: { key: string; result: Promise<T> } | undefined;

    get(key: string, load: () => Promise<T>): Promise<T> {
        if (this.last?.key === key) return this.last.result;
        const entry = { key, result: load() };
        this.last = entry;
        entry.result.catch(() => {
            if (this.last === entry) this.last = undefined;
        });
        return entry.result;
    }
}

/** Human-readable message of a failed request, taken from its problem+json body if present. */
export async function problemMessage(response: Response, subject: string): Promise<string> {
    try {
        const problem = (await response.json()) as ProblemDto;
        return problem.detail ?? problem.title;
    } catch {
        return `${subject} request failed with HTTP ${response.status}`;
    }
}
