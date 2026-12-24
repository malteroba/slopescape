import { type UrlWindow, readParam, replaceParam } from '@/adapters/out/url/url-param';
import type { TextureModeStore } from '@/application/ports/texture-mode-store';
import { DEFAULT_TEXTURE_MODE, TEXTURE_MODES, type TextureMode } from '@/domain/settings/texture-mode';

export const TEXTURE_PARAM = 'texture';

/**
 * Keeps the texture mode in the URL (FR-TEX-007): `?texture=<mode>`, left out for the default mode. Switching
 * replaces the history entry, so back/forward still step between ski areas; the other parameters are kept.
 */
export class UrlTextureModeStore implements TextureModeStore {
    constructor(private readonly window: UrlWindow) {}

    load(): TextureMode | undefined {
        const value = readParam(this.window, TEXTURE_PARAM)?.trim();
        return TEXTURE_MODES.find((mode) => mode === value);
    }

    save(mode: TextureMode): void {
        replaceParam(this.window, TEXTURE_PARAM, mode === DEFAULT_TEXTURE_MODE ? undefined : mode);
    }
}
