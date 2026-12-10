import sharp from 'sharp';
import type { ImageEncoder } from '@/application/ports/image-encoder';
import type { RasterImage } from '@/domain/raster-image';

export class SharpWebpEncoder implements ImageEncoder {
    readonly contentType = 'image/webp';
    readonly fileExtension = 'webp';

    constructor(private readonly quality = 85) {}

    async encode(image: RasterImage): Promise<Uint8Array> {
        const buffer = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } })
            .webp({ quality: this.quality })
            .toBuffer();
        return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    }
}
