import type { BBox } from '@/domain/geo';
import type { LandCover } from '@/domain/land-cover';

export interface LandCoverRepository {
    /** Land cover clipped to the bounding box. */
    load(bbox: BBox): Promise<LandCover>;
}
