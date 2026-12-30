import { CanvasLandCoverRasterizer } from '@/adapters/out/canvas/canvas-land-cover-rasterizer';
import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverImage } from '@/application/ports/surface-builder';
import { logDuration } from '@/application/services/log-duration';
import type { LayerBuild } from '@/domain/layers/layer-build';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import type { LandCoverSurfaceInput } from '@/domain/map-features/land-cover-surface';
import { type GroundRelief, groundRelief } from '@/domain/terrain/ground-relief';
import type { TerrainLight, TerrainLightOptions, TerrainLightStrip } from '@/domain/terrain/terrain-light';
import type { TerrainMesh, TerrainMeshInput } from '@/domain/terrain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { bakeLight, buildLayer, buildMesh, computeGround, drawLandCover, estimateDifficulties } from './layer-geometry-jobs';

/** Messages to the geometry worker; a terrain is sent once before the layer builds on it. */
export type LayerWorkerRequest =
    /** The model comes without `colors` and `uvs`, which only the renderer needs. */
    | { type: 'terrain'; terrainId: number; model: TerrainModel }
    | { type: 'build'; jobId: number; terrainId: number; build: LayerBuild }
    | { type: 'mesh'; jobId: number; input: TerrainMeshInput }
    | { type: 'estimate'; jobId: number; terrainId: number; features: readonly SkiFeature[] }
    | { type: 'light'; jobId: number; terrainId: number; strip: TerrainLightStrip; options: TerrainLightOptions }
    | { type: 'ground'; jobId: number; terrainId: number; style: LandCoverSurfaceStyle }
    | { type: 'land-cover'; jobId: number; terrainId: number; input: LandCoverSurfaceInput };

export type LayerWorkerResponse =
    | { type: 'built'; jobId: number; geometry: LayerGeometry }
    | { type: 'meshed'; jobId: number; mesh: TerrainMesh }
    | { type: 'estimated'; jobId: number; features: SkiFeature[] }
    | { type: 'lit'; jobId: number; light: TerrainLight }
    | { type: 'grounded'; jobId: number; facetColors: Float32Array }
    | { type: 'covered'; jobId: number; surface: LandCoverImage }
    | { type: 'failed'; jobId: number; message: string };

/** Worker side: keeps the latest terrain and builds on it (layers, run difficulties, light, surface). */
export class LayerWorkerHandler {
    private terrain: { id: number; model: TerrainModel; relief?: GroundRelief } | undefined;

    constructor(private readonly rasterizer: LandCoverRasterizer = new CanvasLandCoverRasterizer()) {}

    /** The response to a job, a promise for those that end later; `undefined` for a terrain, which needs none. */
    handle(request: LayerWorkerRequest): LayerWorkerResponse | Promise<LayerWorkerResponse> | undefined {
        if (request.type === 'terrain') {
            this.terrain = { id: request.terrainId, model: request.model };
            return undefined;
        }
        const { jobId } = request;
        const failed = (error: unknown): LayerWorkerResponse => ({
            type: 'failed',
            jobId,
            message: error instanceof Error ? error.message : String(error),
        });
        try {
            const response = this.run(request);
            return response instanceof Promise ? response.catch(failed) : response;
        } catch (error) {
            return failed(error);
        }
    }

    private run(request: Exclude<LayerWorkerRequest, { type: 'terrain' }>): LayerWorkerResponse | Promise<LayerWorkerResponse> {
        const { jobId } = request;
        if (request.type === 'mesh') return { type: 'meshed', jobId, mesh: buildMesh(request.input) };
        if (this.terrain?.id !== request.terrainId) throw new Error('Terrain of the layer is not loaded');
        const { model } = this.terrain;
        switch (request.type) {
            case 'ground':
            case 'land-cover':
                return this.surface(request, this.terrain);
            case 'light':
                return { type: 'lit', jobId, light: bakeLight(model, request.options, request.strip) };
            case 'estimate':
                return { type: 'estimated', jobId, features: estimateDifficulties(request.features, model) };
            case 'build':
                return { type: 'built', jobId, geometry: buildLayer(request.build, model) };
        }
    }

    private async surface(
        request: Extract<LayerWorkerRequest, { type: 'ground' | 'land-cover' }>,
        terrain: { model: TerrainModel; relief?: GroundRelief }
    ): Promise<LayerWorkerResponse> {
        const { jobId } = request;
        const { model } = terrain;
        // both jobs need it; the second one may run in another worker, which then computes it again
        if (model.surface === 'simplified') terrain.relief ??= logDuration('Ground relief computed', () => groundRelief(model));
        const { relief } = terrain;
        if (request.type === 'ground') {
            return { type: 'grounded', jobId, facetColors: computeGround(model, request.style, relief) };
        }
        return { type: 'covered', jobId, surface: await drawLandCover(request.input, model, this.rasterizer, relief) };
    }
}

/** The images and the buffers of the typed arrays of a response, to hand them over without copying. */
export function responseTransferables(response: LayerWorkerResponse): Transferable[] {
    if (response.type === 'built') return geometryTransferables(response.geometry);
    if (response.type === 'meshed') {
        const { samples, indices, calmNormals } = response.mesh;
        return [samples.buffer, indices.buffer, ...(calmNormals ? [calmNormals.buffer] : [])] as ArrayBuffer[];
    }
    if (response.type === 'lit') return [response.light.values.buffer] as ArrayBuffer[];
    if (response.type === 'grounded') return [response.facetColors.buffer] as ArrayBuffer[];
    if (response.type === 'covered') {
        const { image, groundColors } = response.surface;
        return [image, groundColors.buffer as ArrayBuffer];
    }
    return [];
}

/** The buffers of the geometry's typed arrays, to hand them over without copying. */
export function geometryTransferables({ lines, surfaces, solids, ground, smallObjects, vehicles }: LayerGeometry): ArrayBuffer[] {
    const buffers = new Set<ArrayBuffer>();
    const vehicleParts = vehicles.flatMap(({ mesh, paths, distances }) => [mesh, paths, distances]);
    const outlines = surfaces.flatMap((surface) => (surface.outline ? [surface.outline] : []));
    for (const part of [...lines, ...surfaces, ...outlines, ...solids, ...smallObjects.map((tile) => tile.mesh), ...vehicleParts]) {
        for (const value of Object.values(part)) {
            if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.add(value.buffer);
        }
    }
    if (ground.buffer instanceof ArrayBuffer) buffers.add(ground.buffer);
    return [...buffers];
}
