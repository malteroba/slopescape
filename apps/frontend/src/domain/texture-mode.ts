/** Surface appearances the user can choose from; `aerial*` come from the backend, the others are generated from the DEM. */
export const TEXTURE_MODES = ['aerial', 'aerial-pistes', 'slope', 'elevation'] as const;
export type TextureMode = (typeof TEXTURE_MODES)[number];

export type RemoteTextureStyle = Extract<TextureMode, 'aerial' | 'aerial-pistes'>;

export const DEFAULT_TEXTURE_MODE: TextureMode = 'aerial';

export const isRemoteTexture = (mode: TextureMode): mode is RemoteTextureStyle => mode === 'aerial' || mode === 'aerial-pistes';
