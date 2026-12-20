import type { Attributions } from '@/domain/attributions';
import type { BBox } from '@/domain/geo';
import type { RemoteTextureStyle } from '@/domain/texture-mode';

export interface TextureImage {
    /** Encoded image, equirectangular, exactly covering the bbox, north up. */
    image: Blob;
    sources: string[];
    attributions: Attributions;
}

export interface TextureRepository {
    load(bbox: BBox, style: RemoteTextureStyle, maxSize?: number): Promise<TextureImage>;
}
