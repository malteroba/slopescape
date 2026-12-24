import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { RunDifficultyEstimateOptions, RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { TerrainLightBakeOptions, TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuildOptions, TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import { layerName, logDuration } from '@/application/services/log-duration';
import { withEstimatedDifficulties } from '@/domain/difficulty-estimate';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { SkiFeature } from '@/domain/ski-feature';
import { type TerrainLight, buildTerrainLight } from '@/domain/terrain-light';
import { type TerrainMesh, type TerrainMeshInput, buildTerrainMeshFrom } from '@/domain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain-model';
import { meshDetail } from './layer-geometry-protocol';

/** Builds layer geometry and terrain meshes on the calling thread; the fallback where module workers are not available. */
export class SameThreadLayerGeometryBuilder implements LayerGeometryBuilder, TerrainMeshBuilder, RunDifficultyEstimator, TerrainLightBaker {
    async bake(model: TerrainModel, options: TerrainLightBakeOptions = {}): Promise<TerrainLight> {
        options.signal?.throwIfAborted();
        return logDuration('Terrain light baked', () =>
            buildTerrainLight(model, options.maxSize === undefined ? {} : { maxSize: options.maxSize })
        );
    }

    async estimate(
        features: readonly SkiFeature[],
        model: TerrainModel,
        options: RunDifficultyEstimateOptions = {}
    ): Promise<SkiFeature[]> {
        options.signal?.throwIfAborted();
        return logDuration('Run difficulties estimated', () => withEstimatedDifficulties(features, model));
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
            return logDuration('Terrain mesh built', () => buildTerrainMeshFrom(what), meshDetail);
        }
        options.signal?.throwIfAborted();
        return logDuration(`${layerName(what.kind)} built`, () => buildLayerGeometry(what, modelOrOptions as TerrainModel));
    }
}
