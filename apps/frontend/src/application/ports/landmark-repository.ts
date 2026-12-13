import type { BBox } from '@/domain/geo';
import type { Landmarks } from '@/domain/landmark';

export interface LandmarkRepository {
    /** Peaks, saddles and named places in the bounding box. */
    load(bbox: BBox): Promise<Landmarks>;
}
