import type { BBox, Terrain } from '@/domain/geo';

export interface TerrainRepository {
    load(bbox: BBox, maxSize?: number): Promise<Terrain>;
}
