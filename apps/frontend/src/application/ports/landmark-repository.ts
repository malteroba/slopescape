import type { Landmarks } from '@/domain/map-data/landmark';
import type { BBox } from '@/domain/shared/geo';

export interface LandmarkRepository {
    /** Peaks, saddles and named places in the bounding box. */
    load(bbox: BBox): Promise<Landmarks>;
}
