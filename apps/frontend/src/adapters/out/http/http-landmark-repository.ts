import type { MapLayerDto, MapLayerId } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { LandmarkRepository } from '@/application/ports/landmark-repository';
import type { BBox } from '@/domain/geo';
import type { Landmarks } from '@/domain/landmark';

/** Peaks and places from the `peaks` and `places` map layers. */
export class HttpLandmarkRepository implements LandmarkRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Landmarks> {
        const [peaks, places] = await Promise.all([this.layer('peaks', bbox), this.layer('places', bbox)]);
        return {
            attribution: peaks.attribution,
            peaks: peaks.features.map(({ id, kind, position: [lon, lat], name, elevationM }) => ({
                id,
                kind,
                position: { lon, lat },
                ...(name !== undefined && { name }),
                ...(elevationM !== undefined && { elevationM }),
            })),
            places: places.features.map(({ id, kind, name, position: [lon, lat] }) => ({ id, kind, name, position: { lon, lat } })),
        };
    }

    private async layer<L extends MapLayerId>(id: L, bbox: BBox): Promise<MapLayerDto<L>> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/${id}?bbox=${bboxParam(bbox)}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Labels'));
        }
        return (await response.json()) as MapLayerDto<L>;
    }
}
