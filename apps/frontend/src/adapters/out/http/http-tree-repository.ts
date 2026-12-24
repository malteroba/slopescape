import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { TreeRepository } from '@/application/ports/tree-repository';
import type { Tree, Trees } from '@/domain/map-data/tree';
import type { BBox } from '@/domain/shared/geo';

export class HttpTreeRepository implements TreeRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Trees> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'trees', bbox, 'Trees');
        return {
            attribution: layer.attribution,
            trees: layer.features.map((feature): Tree => {
                const details = {
                    id: feature.id,
                    ...(feature.leafType !== undefined && { leafType: feature.leafType }),
                    ...(feature.height !== undefined && { height: feature.height }),
                };
                return feature.type === 'tree'
                    ? { ...details, type: 'tree', position: { lon: feature.position[0], lat: feature.position[1] } }
                    : { ...details, type: 'row', line: feature.line.map(([lon, lat]) => ({ lon, lat })) };
            }),
        };
    }
}
