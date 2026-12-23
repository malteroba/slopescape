/** Where browsers get the images of the map from: this server (cached), or directly from the provider. */
export const BASE_MAP_DELIVERIES = ['backend', 'direct'] as const;
export type BaseMapDelivery = (typeof BASE_MAP_DELIVERIES)[number];

/** `GET /api/v1/base-map`: the map behind the ski areas (FR-SEARCH-017, ADR-0039). */
export interface BaseMapDto {
    /** With `{z}`, `{x}` and `{y}`; starts with `/` for images from this server. */
    tileUrl: string;
}
