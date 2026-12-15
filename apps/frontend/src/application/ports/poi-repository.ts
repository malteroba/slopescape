import type { BBox } from '@/domain/geo';
import type { Pois } from '@/domain/poi';

export interface PoiRepository {
    /** Points of interest (gastronomy, ski services, transport, safety) in the bounding box. */
    load(bbox: BBox): Promise<Pois>;
}
