import type { LandCover } from '@/domain/map-data/land-cover';
import type { BBox } from '@/domain/shared/geo';

export interface LandCoverRepository {
    /** Land cover clipped to the bounding box. */
    load(bbox: BBox): Promise<LandCover>;
}
