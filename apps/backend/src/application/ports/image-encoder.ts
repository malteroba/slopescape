import type { RasterImage } from '@/domain/raster-image';

export interface ImageEncoder {
    readonly contentType: string;
    readonly fileExtension: string;
    encode(image: RasterImage): Promise<Uint8Array>;
}
