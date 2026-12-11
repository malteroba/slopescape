/** Texture styles served by `GET /api/v1/texture` (generated styles like slope live in the frontend). */
export const TEXTURE_STYLES = ['aerial', 'aerial-pistes'] as const;
export type TextureStyle = (typeof TEXTURE_STYLES)[number];

/** Comma-separated IDs of the tile sources used, base layer first. */
export const TEXTURE_SOURCES_HEADER = 'x-slopescape-texture-sources';
/** URI-encoded JSON `string[]` with the attributions of all tile sources used (HTTP headers are Latin-1 only). */
export const TEXTURE_ATTRIBUTIONS_HEADER = 'x-slopescape-attributions';

export function encodeAttributionsHeader(attributions: readonly string[]): string {
    return encodeURIComponent(JSON.stringify(attributions));
}

export function decodeAttributionsHeader(value: string | null | undefined): string[] {
    if (!value) {
        return [];
    }
    try {
        const parsed: unknown = JSON.parse(decodeURIComponent(value));
        return Array.isArray(parsed) ? parsed.filter((a): a is string => typeof a === 'string') : [];
    } catch {
        return [];
    }
}
