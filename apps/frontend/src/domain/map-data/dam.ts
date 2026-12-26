import type { GeoPoint } from '@/domain/shared/geo';

/** A dam wall from OSM by its footprint (FR-FEAT-025). */
export interface Dam {
    id: string;
    /** Open ring (last point ≠ first). */
    ring: readonly GeoPoint[];
}

export interface Dams {
    dams: Dam[];
    attribution: string;
}
