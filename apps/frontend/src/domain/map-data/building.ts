import type { GeoPoint } from '@/domain/shared/geo';

export const BUILDING_CATEGORIES = ['lift-station', 'hut', 'accommodation', 'religious', 'residential', 'outbuilding', 'other'] as const;
export type BuildingCategory = (typeof BUILDING_CATEGORIES)[number];

export type BuildingShape =
    | { type: 'footprint'; ring: readonly GeoPoint[] }
    | {
          type: 'point';
          position: GeoPoint;
          /** Direction of the lift at the station in degrees clockwise from north. */
          bearingDeg?: number;
      };

/** A building from OSM (FR-FEAT-004); `height` and `levels` only if mapped. */
export interface Building {
    id: string;
    category: BuildingCategory;
    shape: BuildingShape;
    name?: string;
    /** Metres above the ground. */
    height?: number;
    levels?: number;
}

export interface Buildings {
    buildings: Building[];
    attribution: string;
}
