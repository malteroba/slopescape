import { type FetchFn, problemMessage } from '@/adapters/out/http/http-support';
import type { GeoPoint } from '@/domain/shared/geo';
import { type EncodedBorders, decodeBorders } from '@/domain/ski-areas/country-borders';

/** The country borders on the map of ski areas (FR-SEARCH-017), a file shipped with the app. */
export class HttpCountryBorders {
    constructor(
        private readonly url: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(): Promise<GeoPoint[][]> {
        const response = await this.fetchFn(this.url);
        if (!response.ok) throw new Error(await problemMessage(response, 'Country borders'));
        return decodeBorders((await response.json()) as EncodedBorders);
    }
}
