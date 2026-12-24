import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { BuildingRepository } from '@/application/ports/building-repository';
import type { Building, Buildings } from '@/domain/map-data/building';
import type { BBox } from '@/domain/shared/geo';

export class HttpBuildingRepository implements BuildingRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Buildings> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'buildings', bbox, 'Buildings');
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
