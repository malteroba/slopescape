import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, LastRequestCache, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { AvalancheBarrierRepository } from '@/application/ports/avalanche-barrier-repository';
import type { AvalancheBarriers } from '@/domain/avalanche-barrier';
import type { BBox } from '@/domain/geo';

export class HttpAvalancheBarrierRepository implements AvalancheBarrierRepository {
    private readonly cache = new LastRequestCache<AvalancheBarriers>();

    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(bbox: BBox): Promise<AvalancheBarriers> {
        const key = bboxParam(bbox);
        return this.cache.get(key, () => this.fetch(key));
    }

    private async fetch(bboxKey: string): Promise<AvalancheBarriers> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/avalanche-barriers?bbox=${bboxKey}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Avalanche barriers'));
        }
        const layer = (await response.json()) as MapLayerDto<'avalanche-barriers'>;
        return {
            attribution: layer.attribution,
            barriers: layer.features.map((feature) => ({ id: feature.id, line: feature.line.map(([lon, lat]) => ({ lon, lat })) })),
        };
    }
}
