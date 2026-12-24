import type { Buildings } from '@/domain/map-data/building';
import type { BBox } from '@/domain/shared/geo';

export interface BuildingRepository {
    /** Buildings intersecting the bounding box. */
    load(bbox: BBox): Promise<Buildings>;
}
