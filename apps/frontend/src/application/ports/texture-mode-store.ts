import type { TextureMode } from '@/domain/settings/texture-mode';

/** Keeps the chosen texture mode, so that a link or a reload shows the same surface (FR-TEX-007). */
export interface TextureModeStore {
    /** The kept mode, or `undefined` for the default. */
    load(): TextureMode | undefined;
    save(mode: TextureMode): void;
}
