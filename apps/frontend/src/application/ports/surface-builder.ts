import type { LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { LandCoverSurfaceInput } from '@/domain/map-features/land-cover-surface';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

export interface SurfaceBuildOptions {
    /** Aborted when the surface is no longer needed (another texture mode or terrain); the result then rejects. */
    signal?: AbortSignal;
}

/** Land cover drawn as an image of its kinds (`LandCoverRasterizer`), north up; the caller closes it if it does not show it. */
export interface LandCoverImage {
    image: ImageBitmap;
    /** The ground below, see `LandCoverSurface`. */
    groundColors: Float32Array;
}

/** Colours the surface of a terrain in the land-cover mode, possibly in another thread (ADR-0045). */
export interface SurfaceBuilder {
    /** The ground of a low-poly terrain before its land cover is known (`bareGround`). */
    buildGround(model: TerrainModel, style: LandCoverSurfaceStyle, options?: SurfaceBuildOptions): Promise<Float32Array>;
    /** The land cover with the ground below it (`landCoverSurface`). */
    buildLandCover(input: LandCoverSurfaceInput, model: TerrainModel, options?: SurfaceBuildOptions): Promise<LandCoverImage>;
}
