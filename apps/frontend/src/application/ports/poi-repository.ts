import type { Pois } from '@/domain/map-data/poi';
import type { BBox } from '@/domain/shared/geo';

export interface PoiRepository {
    /** Points of interest (gastronomy, ski services, transport, safety) in the bounding box. */
    load(bbox: BBox): Promise<Pois>;
}
