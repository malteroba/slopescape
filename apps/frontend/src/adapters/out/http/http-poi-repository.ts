import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { PoiRepository } from '@/application/ports/poi-repository';
import type { BBox } from '@/domain/geo';
import type { Poi, Pois } from '@/domain/poi';

/** Points of interest from the `pois` map layer. */
export class HttpPoiRepository implements PoiRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Pois> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/pois?bbox=${bboxParam(bbox)}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Points of interest'));
        }
        const layer = (await response.json()) as MapLayerDto<'pois'>;
        return {
            attribution: layer.attribution,
            pois: layer.features.map(
                ({ id, category, kind, position: [lon, lat], name, cuisines, parkingType, capacity, fee, operator }): Poi => ({
                    id,
                    category,
                    kind,
                    position: { lon, lat },
                    ...(name !== undefined && { name }),
                    ...(cuisines !== undefined && { cuisines }),
                    ...(parkingType !== undefined && { parkingType }),
                    ...(capacity !== undefined && { capacity }),
                    ...(fee !== undefined && { fee }),
                    ...(operator !== undefined && { operator }),
                })
            ),
        };
    }
}
