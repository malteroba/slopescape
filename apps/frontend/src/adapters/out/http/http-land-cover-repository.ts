import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { BBox } from '@/domain/geo';
import type { LandCover, LandCoverFeature } from '@/domain/land-cover';

/** Loads the `landcover` layer. */
export class HttpLandCoverRepository implements LandCoverRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<LandCover> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'landcover', bbox, 'Land cover');
        return {
            attribution: layer.attribution,
            features: layer.features.map((feature): LandCoverFeature =>
                feature.type === 'area'
                    ? { ...feature, rings: feature.rings.map((ring) => ring.map(([lon, lat]) => ({ lon, lat }))) }
                    : { ...feature, line: feature.line.map(([lon, lat]) => ({ lon, lat })) }
            ),
        };
    }
}
