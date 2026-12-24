import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { CliffRepository } from '@/application/ports/cliff-repository';
import type { Cliffs } from '@/domain/map-data/cliff';
import type { BBox } from '@/domain/shared/geo';

export class HttpCliffRepository implements CliffRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Cliffs> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'cliffs', bbox, 'Cliffs');
        return {
            attribution: layer.attribution,
            cliffs: layer.features.map((feature) => ({ id: feature.id, line: feature.line.map(([lon, lat]) => ({ lon, lat })) })),
        };
    }
}
