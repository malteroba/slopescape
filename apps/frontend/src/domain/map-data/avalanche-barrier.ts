import type { GeoPoint } from '@/domain/shared/geo';

/** An avalanche barrier from OSM (FR-FEAT-011): snow bridge, snow net or fence, mapped as a line. */
export interface AvalancheBarrier {
    id: string;
    line: readonly GeoPoint[];
}

export interface AvalancheBarriers {
    barriers: AvalancheBarrier[];
    attribution: string;
}
