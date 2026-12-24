import type { AvalancheBarriers } from '@/domain/map-data/avalanche-barrier';
import type { BBox } from '@/domain/shared/geo';

export interface AvalancheBarrierRepository {
    /** Avalanche barriers in the bounding box. */
    load(bbox: BBox): Promise<AvalancheBarriers>;
}
