import type { LandCoverDrawing } from '@/domain/map-features/land-cover-drawing';

export interface LandCoverRasterizer {
    /** Renders the drawing into an image, north up. */
    rasterize(drawing: LandCoverDrawing): Promise<ImageBitmap>;
}
