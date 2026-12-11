import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, LastRequestCache, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { BuildingRepository } from '@/application/ports/building-repository';
import type { Building, Buildings } from '@/domain/building';
import type { BBox } from '@/domain/geo';

/** Keeps the last region, so that the building and forest layers share one request. */
export class HttpBuildingRepository implements BuildingRepository {
    private readonly cache = new LastRequestCache<Buildings>();

    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(bbox: BBox): Promise<Buildings> {
        const key = bboxParam(bbox);
        return this.cache.get(key, () => this.fetch(key));
    }

    private async fetch(bboxKey: string): Promise<Buildings> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/buildings?bbox=${bboxKey}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Buildings'));
        }
        const layer = (await response.json()) as MapLayerDto<'buildings'>;
        return {
            attribution: layer.attribution,
            buildings: layer.features.map(({ id, category, shape, name, height, levels }): Building => ({
                id,
                category,
                shape:
                    shape.type === 'footprint'
                        ? { type: 'footprint', ring: shape.ring.map(([lon, lat]) => ({ lon, lat })) }
                        : {
                              type: 'point',
                              position: { lon: shape.position[0], lat: shape.position[1] },
                              ...(shape.bearingDeg !== undefined && { bearingDeg: shape.bearingDeg }),
                          },
                ...(name !== undefined && { name }),
                ...(height !== undefined && { height }),
                ...(levels !== undefined && { levels }),
            })),
        };
    }
}
