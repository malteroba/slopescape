import type { BBoxDto } from './terrain';

/** Element of `GET /api/v1/regions`. */
export interface RegionDto {
    id: string;
    name: string;
    bbox: BBoxDto;
}

/** Response of `GET /api/v1/attributions`. */
export type AttributionsDto = string[];
