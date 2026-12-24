import { TEXTURE_ATTRIBUTIONS_HEADER, TEXTURE_SOURCES_HEADER, decodeAttributionsHeader } from '@slopescape/contracts';
import { type FetchFn, bboxParam, problemMessage } from '@/adapters/out/http/http-support';
import type { TextureImage, TextureRepository } from '@/application/ports/texture-repository';
import type { RemoteTextureStyle } from '@/domain/settings/texture-mode';
import type { BBox } from '@/domain/shared/geo';

export class HttpTextureRepository implements TextureRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox, style: RemoteTextureStyle, maxSize?: number): Promise<TextureImage> {
        const params = new URLSearchParams({ bbox: bboxParam(bbox), style });
        if (maxSize !== undefined) {
            params.set('maxSize', String(maxSize));
        }
        const response = await this.fetchFn(`${this.baseUrl}/api/v1/texture?${params.toString()}`);
        if (!response.ok) {
            throw new Error(await problemMessage(response, 'Texture'));
        }
        const sources = response.headers.get(TEXTURE_SOURCES_HEADER);
        return {
            image: await response.blob(),
            sources: sources ? sources.split(',') : [],
            attributions: decodeAttributionsHeader(response.headers.get(TEXTURE_ATTRIBUTIONS_HEADER)),
        };
    }
}
