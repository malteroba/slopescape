import type { GeoPoint } from '@/domain/shared/geo';

/**
 * A cliff from OSM (FR-FEAT-012), mapped as the top edge of the rock face; the lower side lies to the right of the
 * line direction.
 */
export interface Cliff {
    id: string;
    line: readonly GeoPoint[];
}

export interface Cliffs {
    cliffs: Cliff[];
    attribution: string;
}
