import type { LandCoverDrawing } from '@/domain/land-cover';

export interface LandCoverRasterizer {
    /** Renders the drawing into an image, north up. */
    rasterize(drawing: LandCoverDrawing): Promise<ImageBitmap>;
}
