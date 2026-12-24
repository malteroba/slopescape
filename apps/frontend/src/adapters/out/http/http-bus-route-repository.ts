import type { LonLatDto } from '@slopescape/contracts';
import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { BusRouteRepository } from '@/application/ports/bus-route-repository';
import type { BusRoute, BusRoutes } from '@/domain/map-data/bus-route';
import type { BBox, GeoPoint } from '@/domain/shared/geo';

const toPoint = ([lon, lat]: LonLatDto): GeoPoint => ({ lon, lat });

/** Bus routes from the `bus-routes` map layer. */
export class HttpBusRouteRepository implements BusRouteRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<BusRoutes> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'bus-routes', bbox, 'Bus routes');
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
