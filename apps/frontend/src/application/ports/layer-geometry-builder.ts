import type { LayerBuild } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { TerrainModel } from '@/domain/terrain-model';

export interface LayerBuildOptions {
    /** Aborted when the build is no longer needed (a newer selection); the result then rejects. */
    signal?: AbortSignal;
    /** Built before the waiting layers that are not urgent. */
    urgent?: boolean;
}

/**
 * Places a layer on the terrain (`buildLayerGeometry`), possibly in another thread (ADR-0021). Options leave room
 * for a level of detail or a terrain tile later.
 */
export interface LayerGeometryBuilder {
    build(build: LayerBuild, model: TerrainModel, options?: LayerBuildOptions): Promise<LayerGeometry>;
}
