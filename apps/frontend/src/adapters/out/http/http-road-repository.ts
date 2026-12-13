import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { RoadRepository } from '@/application/ports/road-repository';
import type { BBox } from '@/domain/geo';
import type { Roads } from '@/domain/road';

export class HttpRoadRepository implements RoadRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Roads> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/roads?bbox=${bboxParam(bbox)}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Roads'));
        }
        const layer = (await response.json()) as MapLayerDto<'roads'>;
        return {
            attribution: layer.attribution,
            roads: layer.features.map((feature) => ({
                id: feature.id,
                roadClass: feature.roadClass,
                line: feature.line.map(([lon, lat]) => ({ lon, lat })),
            })),
        };
    }
}
