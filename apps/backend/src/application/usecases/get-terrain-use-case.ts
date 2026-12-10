import type { BoundingBox } from '@/domain/bounding-box';
import type { ElevationGrid } from '@/domain/elevation-grid';

export interface TerrainResult {
    grid: ElevationGrid;
    source: string;
    attribution: string;
}

export interface GetTerrainUseCase {
    getTerrain(bbox: BoundingBox, maxSize?: number): Promise<TerrainResult>;
}
