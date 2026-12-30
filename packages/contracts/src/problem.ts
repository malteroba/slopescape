export const PROBLEM_CONTENT_TYPE = 'application/problem+json';
export const PROBLEM_TYPE_BASE = 'https://slopescape.local/problems/';

export type ProblemTypeSuffix =
    | 'invalid-bbox'
    | 'unauthorized'
    | 'region-too-large'
    | 'region-not-found'
    | 'ski-area-not-found'
    | 'map-tile-not-found'
    | 'catalog-not-ready'
    | 'snow-ratings-not-ready'
    | 'elevation-unavailable'
    | 'texture-unavailable'
    | 'layer-unavailable'
    | 'weather-unavailable'
    | 'internal';

export interface ProblemDto {
    type: string;
    title: string;
    status: number;
    detail?: string;
}
