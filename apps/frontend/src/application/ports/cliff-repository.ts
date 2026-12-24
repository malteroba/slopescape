import type { Cliffs } from '@/domain/map-data/cliff';
import type { BBox } from '@/domain/shared/geo';

export interface CliffRepository {
    /** Cliffs in the bounding box. */
    load(bbox: BBox): Promise<Cliffs>;
}
