import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverImage } from '@/application/ports/surface-builder';
import { layerName, logDuration } from '@/application/services/log-duration';
import { type LayerBuild, buildLayerGeometry } from '@/domain/layers/layer-build';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { type LandCoverSurfaceInput, bareGround, landCoverSurface } from '@/domain/map-features/land-cover-surface';
import { withEstimatedDifficulties } from '@/domain/ski/difficulty-estimate';
import type { GroundRelief } from '@/domain/terrain/ground-relief';
import {
    type TerrainLight,
    type TerrainLightOptions,
    type TerrainLightStrip,
    buildTerrainLightStrip,
} from '@/domain/terrain/terrain-light';
import { type TerrainMesh, type TerrainMeshInput, buildTerrainMeshFrom } from '@/domain/terrain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

/** The jobs of the geometry builders with their durations logged, the same in the worker and on the calling thread. */

export const buildLayer = (build: LayerBuild, model: TerrainModel): LayerGeometry =>
    logDuration(`${layerName(build.kind)} built`, () => buildLayerGeometry(build, model));

export const buildMesh = (input: TerrainMeshInput): TerrainMesh =>
    logDuration('Terrain mesh built', () => buildTerrainMeshFrom(input), meshDetail);

export const estimateDifficulties = (features: readonly SkiFeature[], model: TerrainModel): SkiFeature[] =>
    logDuration('Run difficulties estimated', () => withEstimatedDifficulties(features, model));

export const bakeLight = (
    model: TerrainModel,
    options: TerrainLightOptions,
    strip: TerrainLightStrip = { index: 0, count: 1 }
): TerrainLight =>
    logDuration(`Terrain light baked${strip.count > 1 ? ` (part ${strip.index + 1} of ${strip.count})` : ''}`, () =>
        buildTerrainLightStrip(model, strip, options)
    );

export const computeGround = (model: TerrainModel, style: LandCoverSurfaceStyle, relief?: GroundRelief): Float32Array =>
    logDuration('Ground computed', () => bareGround(model, style, relief));

/** Computes the land cover with the ground below it and draws it. */
export async function drawLandCover(
    input: LandCoverSurfaceInput,
    model: TerrainModel,
    rasterizer: LandCoverRasterizer,
    relief?: GroundRelief
): Promise<LandCoverImage> {
    const { drawing, groundColors } = logDuration('Land cover computed', () => landCoverSurface(input, model, relief));
    const image = await logDuration('Land cover texture rasterized', () => rasterizer.rasterize(drawing));
    return { image, groundColors };
}

/** Size of a terrain mesh for the duration log. */
function meshDetail(mesh: TerrainMesh): string {
    return `${(mesh.indices.length / 3).toLocaleString('en-US')} triangles`;
}
