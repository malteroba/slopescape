import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { AvalancheBarrierRepository } from '@/application/ports/avalanche-barrier-repository';
import type { AvalancheBarriers } from '@/domain/map-data/avalanche-barrier';
import type { BBox } from '@/domain/shared/geo';

export class HttpAvalancheBarrierRepository implements AvalancheBarrierRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<AvalancheBarriers> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'avalanche-barriers', bbox, 'Avalanche barriers');
        return {
            attribution: layer.attribution,
            barriers: layer.features.map((feature) => ({ id: feature.id, line: feature.line.map(([lon, lat]) => ({ lon, lat })) })),
        };
    }
}
