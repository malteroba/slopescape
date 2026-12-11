import type { AvalancheBarriers } from '@/domain/avalanche-barrier';
import type { BBox } from '@/domain/geo';

export interface AvalancheBarrierRepository {
    /** Avalanche barriers in the bounding box. */
    load(bbox: BBox): Promise<AvalancheBarriers>;
}
