import type { FetchFn } from '@/adapters/out/http/http-support';
import type { RenderingStyleRepository } from '@/application/ports/rendering-style-repository';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle, parseRenderingStyle, resolveRenderingStyle } from '@/domain/rendering-style';

/**
 * Reads the rendering style from a JSON file next to the frontend (`rendering-style.json`), so it can be
 * changed without a rebuild. A missing file means the defaults (the shipped file, bundled); every key is optional.
 */
export class HttpRenderingStyleRepository implements RenderingStyleRepository {
    constructor(
        private readonly url: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(): Promise<RenderingStyle> {
        const response = await this.fetchFn(this.url, { cache: 'no-cache' });
        if (response.status === 404) return DEFAULT_RENDERING_STYLE;
        if (!response.ok) throw new Error(`Rendering style request failed with HTTP ${response.status}`);
        let json: unknown;
        try {
            json = await response.json();
        } catch {
            throw new Error(`${this.url} is not valid JSON`);
        }
        return resolveRenderingStyle(parseRenderingStyle(json));
    }
}
