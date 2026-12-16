import type { BusRoutes } from '@/domain/bus-route';
import type { BBox } from '@/domain/geo';

export interface BusRouteRepository {
    /** Bus routes running through the bounding box, cut to it. */
    load(bbox: BBox): Promise<BusRoutes>;
}
