import type { LandCoverDrawing } from '@/domain/map-features/land-cover-drawing';

export interface LandCoverRasterizer {
    /**
     * Renders the drawing into an opaque image, north up: every colour channel holds the share (0–1) of the pixel covered
     * by the kind at that place in `LAND_COVER_DRAWN_KINDS`; black is ground.
     */
    rasterize(drawing: LandCoverDrawing): Promise<ImageBitmap>;
}
