import type { BaseMapDto } from '@slopescape/contracts';
import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';

/** `GET /api/v1/base-map`: where the images of the map of ski areas come from (FR-SEARCH-017). */
export class HttpBaseMap {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    /** The address of an image with `{z}`, `{x}` and `{y}`. */
    async tileUrl(): Promise<string> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/base-map`);
        if (!response.ok) throw new Error(await problemMessage(response, 'Base map'));
        const { tileUrl } = (await response.json()) as BaseMapDto;
        return tileUrl.startsWith('/') ? `${this.baseUrl}${tileUrl}` : tileUrl;
    }
}
