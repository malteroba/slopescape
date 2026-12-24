import type { MapLayerDto, MapLayerId, ProblemDto } from '@slopescape/contracts';
import type { BBox } from '@/domain/shared/geo';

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

/** The JSON body of a response; a failed request throws its `problemMessage`. */
export async function readJson<T>(response: Response, subject: string): Promise<T> {
    if (!response.ok) throw new Error(await problemMessage(response, subject));
    return (await response.json()) as T;
}

/** Loads a map layer of the region; `subject` names it in the message of a failed request. */
export async function fetchLayer<L extends MapLayerId>(
    fetchFn: FetchFn,
    baseUrl: string,
    id: L,
    bbox: BBox,
    subject: string
): Promise<MapLayerDto<L>> {
    return readJson(await fetchFn(`${baseUrl}/api/v1/layers/${id}?bbox=${bboxParam(bbox)}`), subject);
}
