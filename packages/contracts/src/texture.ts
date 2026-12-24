/** Texture styles served by `GET /api/v1/texture` (generated styles like slope live in the frontend). */
export const TEXTURE_STYLES = ['aerial', 'topo'] as const;

/** Comma-separated IDs of the tile sources used, base layer first. */
export const TEXTURE_SOURCES_HEADER = 'x-slopescape-texture-sources';
/** URI-encoded JSON `TextureAttributionsDto` of all tile sources used (HTTP headers are Latin-1 only). */
export const TEXTURE_ATTRIBUTIONS_HEADER = 'x-slopescape-attributions';

export interface TextureAttributionsDto {
    /** To be shown on the map itself. */
    onMap: string[];
    /** May be shown in the About dialog instead, reachable from the map. */
    about: string[];
}

export function encodeAttributionsHeader({ onMap, about }: TextureAttributionsDto): string {
    return encodeURIComponent(JSON.stringify({ onMap, about }));
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((a): a is string => typeof a === 'string') : []);

export function decodeAttributionsHeader(value: string | null | undefined): TextureAttributionsDto {
    try {
        const parsed: unknown = JSON.parse(decodeURIComponent(value || '{}'));
        if (typeof parsed !== 'object' || parsed === null) return { onMap: [], about: [] };
        return { onMap: strings('onMap' in parsed && parsed.onMap), about: strings('about' in parsed && parsed.about) };
    } catch {
        return { onMap: [], about: [] };
    }
}
