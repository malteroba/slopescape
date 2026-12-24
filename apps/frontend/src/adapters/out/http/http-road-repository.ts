import type { MapLayerDto, MapLayerId, RoadDto } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { RoadRepository } from '@/application/ports/road-repository';
import type { BBox } from '@/domain/geo';
import { ROAD_CLASSES, type Road, type RoadClass, type Roads } from '@/domain/road';

/** Main roads from the `roads` layer and minor roads from the `paths` layer (whose tracks and paths are left out). */
export class HttpRoadRepository implements RoadRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Roads> {
        const [main, minor] = await Promise.all([this.layer('roads', bbox), this.layer('paths', bbox)]);
        const features = [
            ...main.features.map((feature) => ({ ...feature, roadClass: feature.roadClass as RoadClass })),
            ...minor.features.flatMap((feature) =>
                isRoadClass(feature.pathClass) ? [{ ...feature, roadClass: feature.pathClass as RoadClass }] : []
            ),
        ];
        return {
            attribution: main.attribution,
            roads: features.filter(({ structure }) => structure !== 'tunnel').map(toRoad),
            tunnels: features.filter(({ structure }) => structure === 'tunnel').map(toRoad),
        };
    }

    private async layer<L extends MapLayerId>(id: L, bbox: BBox): Promise<MapLayerDto<L>> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/${id}?bbox=${bboxParam(bbox)}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Roads'));
        }
        return (await response.json()) as MapLayerDto<L>;
    }
}

const isRoadClass = (value: string): value is RoadClass => (ROAD_CLASSES as readonly string[]).includes(value);

const toRoad = ({ id, roadClass, structure, line }: Omit<RoadDto, 'roadClass'> & { roadClass: RoadClass }): Road => ({
    id,
    roadClass,
    ...(structure === 'gallery' && { gallery: true as const }),
    line: line.map(([lon, lat]) => ({ lon, lat })),
});
