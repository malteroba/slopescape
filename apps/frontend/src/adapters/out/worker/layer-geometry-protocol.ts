import { type LayerBuild, buildLayerGeometry } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { TerrainModel } from '@/domain/terrain-model';

/** Messages to the layer geometry worker; a terrain is sent once before the builds on it. */
export type LayerWorkerRequest =
    { type: 'terrain'; terrainId: number; model: TerrainModel } | { type: 'build'; jobId: number; terrainId: number; build: LayerBuild };

export type LayerWorkerResponse =
    { type: 'built'; jobId: number; geometry: LayerGeometry } | { type: 'failed'; jobId: number; message: string };

/** Worker side: keeps the latest terrain and builds on it. */
export class LayerWorkerHandler {
    private terrain: { id: number; model: TerrainModel } | undefined;

    handle(request: LayerWorkerRequest): LayerWorkerResponse | undefined {
        if (request.type === 'terrain') {
            this.terrain = { id: request.terrainId, model: request.model };
            return undefined;
        }
        const { jobId } = request;
        if (this.terrain?.id !== request.terrainId) return { type: 'failed', jobId, message: 'Terrain of the layer is not loaded' };
        try {
            return { type: 'built', jobId, geometry: buildLayerGeometry(request.build, this.terrain.model) };
        } catch (error) {
            return { type: 'failed', jobId, message: error instanceof Error ? error.message : String(error) };
        }
    }
}

/** The buffers of the geometry's typed arrays, to hand them over without copying. */
export function geometryTransferables({ lines, surfaces, solids, smallObjects }: LayerGeometry): ArrayBuffer[] {
    const buffers = new Set<ArrayBuffer>();
    for (const part of [...lines, ...surfaces, ...solids, ...smallObjects.map((tile) => tile.mesh)]) {
        for (const value of Object.values(part)) {
            if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.add(value.buffer);
        }
    }
    return [...buffers];
}
