import { CanvasLandCoverRasterizer } from '@/adapters/out/canvas/canvas-land-cover-rasterizer';
import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { RunDifficultyEstimateOptions, RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { LandCoverImage, SurfaceBuildOptions, SurfaceBuilder } from '@/application/ports/surface-builder';
import type { TerrainLightBakeOptions, TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuildOptions, TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { LayerBuild } from '@/domain/layers/layer-build';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import type { LandCoverSurfaceInput } from '@/domain/map-features/land-cover-surface';
import type { TerrainLight } from '@/domain/terrain/terrain-light';
import type { TerrainMesh, TerrainMeshInput } from '@/domain/terrain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import { bakeLight, buildLayer, buildMesh, computeGround, drawLandCover, estimateDifficulties } from './layer-geometry-jobs';

/** Builds layer geometry and terrain meshes on the calling thread; the fallback where module workers are not available. */
export class SameThreadLayerGeometryBuilder
    implements LayerGeometryBuilder, TerrainMeshBuilder, RunDifficultyEstimator, TerrainLightBaker, SurfaceBuilder
{
    constructor(private readonly rasterizer: LandCoverRasterizer = new CanvasLandCoverRasterizer()) {}

    async buildGround(model: TerrainModel, style: LandCoverSurfaceStyle, options: SurfaceBuildOptions = {}): Promise<Float32Array> {
        options.signal?.throwIfAborted();
        return computeGround(model, style);
    }

    async buildLandCover(input: LandCoverSurfaceInput, model: TerrainModel, options: SurfaceBuildOptions = {}): Promise<LandCoverImage> {
        options.signal?.throwIfAborted();
        return drawLandCover(input, model, this.rasterizer);
    }

    async bake(model: TerrainModel, options: TerrainLightBakeOptions = {}): Promise<TerrainLight> {
        options.signal?.throwIfAborted();
        return bakeLight(model, options);
    }

    async estimate(
        features: readonly SkiFeature[],
        model: TerrainModel,
        options: RunDifficultyEstimateOptions = {}
    ): Promise<SkiFeature[]> {
        options.signal?.throwIfAborted();
        return estimateDifficulties(features, model);
    }

    build(build: LayerBuild, model: TerrainModel, options?: LayerBuildOptions): Promise<LayerGeometry>;
    build(input: TerrainMeshInput, options?: TerrainMeshBuildOptions): Promise<TerrainMesh>;
    async build(
        what: LayerBuild | TerrainMeshInput,
        modelOrOptions?: TerrainModel | TerrainMeshBuildOptions,
        options: LayerBuildOptions = {}
    ): Promise<LayerGeometry | TerrainMesh> {
        if ('elevations' in what) {
            (modelOrOptions as TerrainMeshBuildOptions | undefined)?.signal?.throwIfAborted();
            return buildMesh(what);
        }
        options.signal?.throwIfAborted();
        return buildLayer(what, modelOrOptions as TerrainModel);
    }
}
