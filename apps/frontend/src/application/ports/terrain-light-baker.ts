import type { TerrainLight } from '@/domain/terrain/terrain-light';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

export interface TerrainLightBakeOptions {
    /** Aborted when the light is no longer needed (a newer selection); the result then rejects. */
    signal?: AbortSignal;
    /** At most this many light cells per side (`TerrainLightOptions.maxSize`). */
    maxSize?: number;
}

/** Bakes the cast shadows and sky visibility of a terrain (`buildTerrainLight`, ADR-0040), possibly in another thread. */
export interface TerrainLightBaker {
    bake(model: TerrainModel, options?: TerrainLightBakeOptions): Promise<TerrainLight>;
}
