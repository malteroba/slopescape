import type { MapLayerDto, MapLayerId } from '@slopescape/contracts';
import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { RoadRepository } from '@/application/ports/road-repository';
import { ROAD_CLASSES, type Road, type RoadClass, type Roads } from '@/domain/map-data/road';
import type { BBox } from '@/domain/shared/geo';

/** Main roads from the `roads` layer and minor roads from the `paths` layer (whose tracks and paths are left out). */
export class HttpRoadRepository implements RoadRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Roads> {
        const [main, minor] = await Promise.all([this.layer('roads', bbox), this.layer('paths', bbox)]);
        return {
            attribution: main.attribution,
            roads: [
                ...main.features.map((feature) => toRoad(feature.id, feature.roadClass, feature.line)),
                ...minor.features.flatMap((feature) =>
                    isRoadClass(feature.pathClass) ? [toRoad(feature.id, feature.pathClass, feature.line)] : []
                ),
            ],
        };
    }

    private layer<L extends MapLayerId>(id: L, bbox: BBox): Promise<MapLayerDto<L>> {
        return fetchLayer(this.fetchFn, this.baseUrl, id, bbox, 'Roads');
    }
}

const isRoadClass = (value: string): value is RoadClass => (ROAD_CLASSES as readonly string[]).includes(value);

const toRoad = (id: string, roadClass: RoadClass, line: readonly (readonly [number, number])[]): Road => ({
    id,
    roadClass,
    line: line.map(([lon, lat]) => ({ lon, lat })),
});
