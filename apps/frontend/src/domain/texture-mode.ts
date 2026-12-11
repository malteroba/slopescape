/** Surface appearances the user can choose from; `aerial` comes from the backend, the others are generated from the DEM. */
export const TEXTURE_MODES = ['aerial', 'slope', 'elevation'] as const;
export type TextureMode = (typeof TEXTURE_MODES)[number];

export type RemoteTextureStyle = Extract<TextureMode, 'aerial'>;

export const DEFAULT_TEXTURE_MODE: TextureMode = 'aerial';

export const isRemoteTexture = (mode: TextureMode): mode is RemoteTextureStyle => mode === 'aerial';
