/**
 * Surface appearances the user can choose from; remote styles come from the backend, `landcover` is drawn from OSM
 * land cover in the browser, `temperature` lays the forecast over it and the others are generated from the DEM.
 */
export const TEXTURE_MODES = ['landcover', 'aerial', 'topo', 'slope', 'temperature', 'elevation'] as const;
export type TextureMode = (typeof TEXTURE_MODES)[number];

const REMOTE_TEXTURE_STYLES = ['aerial', 'topo'] as const;
export type RemoteTextureStyle = (typeof REMOTE_TEXTURE_STYLES)[number];

export const DEFAULT_TEXTURE_MODE: TextureMode = 'landcover';

/** The temperatures lie over the land cover, so changing between both draws nothing anew. */
export const showsLandCover = (mode: TextureMode): boolean => mode === 'landcover' || mode === 'temperature';

export const isRemoteTexture = (mode: TextureMode): mode is RemoteTextureStyle =>
    (REMOTE_TEXTURE_STYLES as readonly string[]).includes(mode);
