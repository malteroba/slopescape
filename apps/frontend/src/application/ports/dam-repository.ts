import type { Dams } from '@/domain/map-data/dam';
import type { BBox } from '@/domain/shared/geo';

export interface DamRepository {
    /** Dam walls lying in the bounding box as a whole. */
    load(bbox: BBox): Promise<Dams>;
}
