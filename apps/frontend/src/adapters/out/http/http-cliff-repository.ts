import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, LastRequestCache, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { CliffRepository } from '@/application/ports/cliff-repository';
import type { Cliffs } from '@/domain/cliff';
import type { BBox } from '@/domain/geo';

export class HttpCliffRepository implements CliffRepository {
    private readonly cache = new LastRequestCache<Cliffs>();

    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(bbox: BBox): Promise<Cliffs> {
        const key = bboxParam(bbox);
        return this.cache.get(key, () => this.fetch(key));
    }

    private async fetch(bboxKey: string): Promise<Cliffs> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/cliffs?bbox=${bboxKey}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Cliffs'));
        }
        const layer = (await response.json()) as MapLayerDto<'cliffs'>;
        return {
            attribution: layer.attribution,
            cliffs: layer.features.map((feature) => ({ id: feature.id, line: feature.line.map(([lon, lat]) => ({ lon, lat })) })),
        };
    }
}
