import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layer-build';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { TerrainModel } from '@/domain/terrain-model';

/** Builds layer geometry on the calling thread; the fallback where module workers are not available. */
export class SameThreadLayerGeometryBuilder implements LayerGeometryBuilder {
    async build(build: LayerBuild, model: TerrainModel, options: LayerBuildOptions = {}): Promise<LayerGeometry> {
        options.signal?.throwIfAborted();
        return buildLayerGeometry(build, model);
    }
}
