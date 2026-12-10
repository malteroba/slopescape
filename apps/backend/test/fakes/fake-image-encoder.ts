import type { ImageEncoder } from '@/application/ports/image-encoder';
import type { RasterImage } from '@/domain/raster-image';

/** "Encodes" by returning the raw RGBA bytes and remembers every encoded image. */
export class FakeImageEncoder implements ImageEncoder {
    readonly contentType = 'image/x-rgba';
    readonly fileExtension = 'rgba';
    readonly images: RasterImage[] = [];

    async encode(image: RasterImage): Promise<Uint8Array> {
        this.images.push(image);
        return new Uint8Array(image.data);
    }
}
