import type { Buildings } from '@/domain/building';
import type { BBox } from '@/domain/geo';

export interface BuildingRepository {
    /** Buildings intersecting the bounding box. */
    load(bbox: BBox): Promise<Buildings>;
}
