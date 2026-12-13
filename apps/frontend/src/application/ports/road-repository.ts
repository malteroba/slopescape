import type { BBox } from '@/domain/geo';
import type { Roads } from '@/domain/road';

export interface RoadRepository {
    /** Main roads in the bounding box. */
    load(bbox: BBox): Promise<Roads>;
}
