import type { Attributions } from '@/domain/legal/attributions';
import type { RemoteTextureStyle } from '@/domain/settings/texture-mode';
import type { BBox } from '@/domain/shared/geo';

export interface TextureImage {
    /** Encoded image, equirectangular, exactly covering the bbox, north up. */
    image: Blob;
    sources: string[];
    attributions: Attributions;
}

export interface TextureRepository {
    load(bbox: BBox, style: RemoteTextureStyle, maxSize?: number): Promise<TextureImage>;
}
