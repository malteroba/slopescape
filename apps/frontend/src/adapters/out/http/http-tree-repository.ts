import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, LastRequestCache, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { TreeRepository } from '@/application/ports/tree-repository';
import type { BBox } from '@/domain/geo';
import type { Tree, Trees } from '@/domain/tree';

export class HttpTreeRepository implements TreeRepository {
    private readonly cache = new LastRequestCache<Trees>();

    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(bbox: BBox): Promise<Trees> {
        const key = bboxParam(bbox);
        return this.cache.get(key, () => this.fetch(key));
    }

    private async fetch(bboxKey: string): Promise<Trees> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/trees?bbox=${bboxKey}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Trees'));
        }
        const layer = (await response.json()) as MapLayerDto<'trees'>;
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
