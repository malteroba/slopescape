import type { Cliffs } from '@/domain/cliff';
import type { BBox } from '@/domain/geo';

export interface CliffRepository {
    /** Cliffs in the bounding box. */
    load(bbox: BBox): Promise<Cliffs>;
}
