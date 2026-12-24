import { CanvasLandCoverRasterizer } from '@/adapters/out/canvas/canvas-land-cover-rasterizer';
import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverImage } from '@/application/ports/surface-builder';
import { layerName, logDuration } from '@/application/services/log-duration';
import { withEstimatedDifficulties } from '@/domain/difficulty-estimate';
import { type GroundRelief, groundRelief } from '@/domain/ground-relief';
import type { LandCoverStyle } from '@/domain/land-cover';
import { type LandCoverSurfaceInput, bareGround, landCoverSurface } from '@/domain/land-cover-surface';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { SkiFeature } from '@/domain/ski-feature';
import { type TerrainLight, buildTerrainLight } from '@/domain/terrain-light';
import { type TerrainMesh, type TerrainMeshInput, buildTerrainMeshFrom } from '@/domain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain-model';

/** Messages to the geometry worker; a terrain is sent once before the layer builds on it. */
export type LayerWorkerRequest =
    | { type: 'terrain'; terrainId: number; model: TerrainModel }
    | { type: 'build'; jobId: number; terrainId: number; build: LayerBuild }
    | { type: 'mesh'; jobId: number; input: TerrainMeshInput }
    | { type: 'estimate'; jobId: number; terrainId: number; features: readonly SkiFeature[] }
    | { type: 'light'; jobId: number; terrainId: number; maxSize?: number }
    | { type: 'ground'; jobId: number; terrainId: number; style: LandCoverStyle }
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
        if (request.type === 'mesh') {
            try {
                const mesh = logDuration('Terrain mesh built', () => buildTerrainMeshFrom(request.input), meshDetail);
                return { type: 'meshed', jobId, mesh };
            } catch (error) {
                return { type: 'failed', jobId, message: error instanceof Error ? error.message : String(error) };
            }
        }
        if (this.terrain?.id !== request.terrainId) return { type: 'failed', jobId, message: 'Terrain of the layer is not loaded' };
        if (request.type === 'ground' || request.type === 'land-cover') {
            return this.surface(request, this.terrain).catch((error: unknown) => ({
                type: 'failed',
                jobId,
                message: error instanceof Error ? error.message : String(error),
            }));
        }
        if (request.type === 'light') {
            const { model } = this.terrain;
            try {
                return {
                    type: 'lit',
                    jobId,
                    light: logDuration('Terrain light baked', () =>
                        buildTerrainLight(model, request.maxSize === undefined ? {} : { maxSize: request.maxSize })
                    ),
                };
            } catch (error) {
                return { type: 'failed', jobId, message: error instanceof Error ? error.message : String(error) };
            }
        }
        if (request.type === 'estimate') {
            const { model } = this.terrain;
            try {
                const features = logDuration('Run difficulties estimated', () => withEstimatedDifficulties(request.features, model));
                return { type: 'estimated', jobId, features };
            } catch (error) {
                return { type: 'failed', jobId, message: error instanceof Error ? error.message : String(error) };
            }
        }
        try {
            const { build } = request;
            const { model } = this.terrain;
            return {
                type: 'built',
                jobId,
                geometry: logDuration(`${layerName(build.kind)} built`, () => buildLayerGeometry(build, model)),
            };
        } catch (error) {
            return { type: 'failed', jobId, message: error instanceof Error ? error.message : String(error) };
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
            return { type: 'grounded', jobId, facetColors: logDuration('Ground computed', () => bareGround(model, request.style, relief)) };
        }
        return { type: 'covered', jobId, surface: await drawLandCover(request.input, model, this.rasterizer, relief) };
    }
}

/** Computes the land cover with the ground below it and draws it. */
export async function drawLandCover(
    input: LandCoverSurfaceInput,
    model: TerrainModel,
    rasterizer: LandCoverRasterizer,
    relief?: GroundRelief
): Promise<LandCoverImage> {
    const { drawing, facetColors } = logDuration('Land cover computed', () => landCoverSurface(input, model, relief));
    const image = await logDuration('Land cover texture rasterized', () => rasterizer.rasterize(drawing));
    return { image, ...(facetColors && { facetColors }) };
}

/** The images and the buffers of the typed arrays of a response, to hand them over without copying. */
export function responseTransferables(response: LayerWorkerResponse): Transferable[] {
    if (response.type === 'built') return geometryTransferables(response.geometry);
    if (response.type === 'meshed') return [response.mesh.samples.buffer, response.mesh.indices.buffer] as ArrayBuffer[];
    if (response.type === 'lit') return [response.light.values.buffer] as ArrayBuffer[];
    if (response.type === 'grounded') return [response.facetColors.buffer] as ArrayBuffer[];
    if (response.type === 'covered') {
        const { image, facetColors } = response.surface;
        return facetColors ? [image, facetColors.buffer as ArrayBuffer] : [image];
    }
    return [];
}

/** The buffers of the geometry's typed arrays, to hand them over without copying. */
export function geometryTransferables({ lines, surfaces, solids, ground, smallObjects }: LayerGeometry): ArrayBuffer[] {
    const buffers = new Set<ArrayBuffer>();
    const outlines = surfaces.flatMap((surface) => (surface.outline ? [surface.outline] : []));
    for (const part of [...lines, ...surfaces, ...outlines, ...solids, ...smallObjects.map((tile) => tile.mesh)]) {
        for (const value of Object.values(part)) {
            if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) buffers.add(value.buffer);
        }
    }
    if (ground.buffer instanceof ArrayBuffer) buffers.add(ground.buffer);
    return [...buffers];
}

/** Size of a terrain mesh for the duration log. */
export function meshDetail(mesh: TerrainMesh): string {
    return `${(mesh.indices.length / 3).toLocaleString('en-US')} triangles`;
}
