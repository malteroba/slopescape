import type { TerrainMesh, TerrainMeshInput } from '@/domain/terrain/terrain-mesh';

export interface TerrainMeshBuildOptions {
    /** Aborted when the mesh is no longer needed (a newer selection); the result then rejects. */
    signal?: AbortSignal;
}

/** Simplifies a terrain grid to a low-poly mesh (`buildTerrainMesh`, ADR-0023), possibly in another thread. */
export interface TerrainMeshBuilder {
    build(input: TerrainMeshInput, options?: TerrainMeshBuildOptions): Promise<TerrainMesh>;
}
