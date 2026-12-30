import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { PoiRepository } from '@/application/ports/poi-repository';
import type { Poi, Pois } from '@/domain/map-data/poi';
import type { BBox } from '@/domain/shared/geo';

/** Points of interest from the `pois` map layer. */
export class HttpPoiRepository implements PoiRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Pois> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'pois', bbox, 'Points of interest');
        return {
            attribution: layer.attribution,
            pois: layer.features.map(({ position: [lon, lat], ...rest }): Poi => ({ ...rest, position: { lon, lat } })),
        };
    }
}
