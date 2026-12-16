import type { LonLatDto, MapLayerDto } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { BusRouteRepository } from '@/application/ports/bus-route-repository';
import type { BusRoute, BusRoutes } from '@/domain/bus-route';
import type { BBox, GeoPoint } from '@/domain/geo';

const toPoint = ([lon, lat]: LonLatDto): GeoPoint => ({ lon, lat });

/** Bus routes from the `bus-routes` map layer. */
export class HttpBusRouteRepository implements BusRouteRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<BusRoutes> {
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/layers/bus-routes?bbox=${bboxParam(bbox)}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Bus routes'));
        }
        const layer = (await response.json()) as MapLayerDto<'bus-routes'>;
        return {
            attribution: layer.attribution,
            routes: layer.features.map(({ stops, lines, ...route }): BusRoute => ({
                ...route,
                stops: stops.map((stop) => ({ id: stop.id, position: toPoint(stop.position) })),
                lines: lines.map((line) => line.map(toPoint)),
            })),
        };
    }
}
