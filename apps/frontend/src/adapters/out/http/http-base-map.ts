import type { BaseMapDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';

/** `?baseMap=direct` or `=backend` overrides the server's setting, to compare how fast both load (ADR-0039). */
export const BASE_MAP_PARAM = 'baseMap';

/** `GET /api/v1/base-map`: where the images of the map of ski areas come from (FR-SEARCH-017). */
export class HttpBaseMap {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    /** The address of an image with `{z}`, `{x}` and `{y}`; `delivery` instead of the server's setting. */
    async tileUrl(delivery: string | null): Promise<string> {
        const query = delivery ? `?${new URLSearchParams({ delivery }).toString()}` : '';
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/base-map${query}`);
        if (!response.ok) throw new Error(await problemMessage(response, 'Base map'));
        const { tileUrl } = (await response.json()) as BaseMapDto;
        return tileUrl.startsWith('/') ? `${this.baseUrl}${tileUrl}` : tileUrl;
    }
}
