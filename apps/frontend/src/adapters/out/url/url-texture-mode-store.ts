import type { TextureModeStore } from '@/application/ports/texture-mode-store';
import { DEFAULT_TEXTURE_MODE, TEXTURE_MODES, type TextureMode } from '@/domain/texture-mode';

export const TEXTURE_PARAM = 'texture';

export type UrlWindow = Pick<Window, 'location' | 'history'>;

/**
 * Keeps the texture mode in the URL (FR-TEX-007): `?texture=<mode>`, left out for the default mode. Switching
 * replaces the history entry, so back/forward still step between ski areas; the other parameters are kept.
 */
export class UrlTextureModeStore implements TextureModeStore {
    constructor(private readonly window: UrlWindow) {}

    load(): TextureMode | undefined {
        const value = new URL(this.window.location.href).searchParams.get(TEXTURE_PARAM)?.trim();
        return TEXTURE_MODES.find((mode) => mode === value);
    }

    save(mode: TextureMode): void {
        const url = new URL(this.window.location.href);
        if (mode === DEFAULT_TEXTURE_MODE) url.searchParams.delete(TEXTURE_PARAM);
        else url.searchParams.set(TEXTURE_PARAM, mode);
        if (url.href !== this.window.location.href) this.window.history.replaceState(this.window.history.state, '', url);
    }
}
