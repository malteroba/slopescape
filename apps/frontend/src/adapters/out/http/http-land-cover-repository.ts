import type { MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { BBox } from '@/domain/geo';
import type { LandCover, LandCoverFeature } from '@/domain/land-cover';

/** Loads the `landcover` layer; keeps the last region, so switching texture modes does not reload it. */
export class HttpLandCoverRepository implements LandCoverRepository {
    private last: { key: string; result: Promise<LandCover> } | undefined;

    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    load(bbox: BBox): Promise<LandCover> {
        const key = bboxParam(bbox);
        if (this.last?.key === key) return this.last.result;
        const result = this.fetch(key);
        const entry = { key, result };
        this.last = entry;
        result.catch(() => {
            if (this.last === entry) this.last = undefined;
        });
        return result;
    }

    private async fetch(bboxKey: string): Promise<LandCover> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/landcover?bbox=${bboxKey}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Land cover'));
        }
        const layer = (await response.json()) as MapLayerDto<'landcover'>;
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
