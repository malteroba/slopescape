import type { Roads } from '@/domain/map-data/road';
import type { BBox } from '@/domain/shared/geo';

export interface RoadRepository {
    /** Main and minor roads in the bounding box. */
    load(bbox: BBox): Promise<Roads>;
}
