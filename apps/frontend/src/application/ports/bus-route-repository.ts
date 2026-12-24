import type { BusRoutes } from '@/domain/map-data/bus-route';
import type { BBox } from '@/domain/shared/geo';

export interface BusRouteRepository {
    /** Bus routes running through the bounding box, cut to it. */
    load(bbox: BBox): Promise<BusRoutes>;
}
