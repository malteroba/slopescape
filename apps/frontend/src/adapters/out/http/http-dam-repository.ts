import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { DamRepository } from '@/application/ports/dam-repository';
import type { Dams } from '@/domain/map-data/dam';
import type { BBox } from '@/domain/shared/geo';

export class HttpDamRepository implements DamRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Dams> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'dams', bbox, 'Dams');
        return {
            attribution: layer.attribution,
            dams: layer.features.map(({ id, ring }) => ({ id, ring: ring.map(([lon, lat]) => ({ lon, lat })) })),
        };
    }
}
