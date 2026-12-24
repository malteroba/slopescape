import type { BBox, Terrain } from '@/domain/shared/geo';

export interface TerrainRepository {
    load(bbox: BBox, maxSize?: number): Promise<Terrain>;
}
