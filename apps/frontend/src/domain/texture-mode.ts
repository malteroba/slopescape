/**
 * Surface appearances the user can choose from; remote styles come from the backend, `landcover` is drawn from OSM
 * land cover in the browser and the others are generated from the DEM.
 */
export const TEXTURE_MODES = ['landcover', 'aerial', 'topo', 'osm', 'slope', 'elevation'] as const;
export type TextureMode = (typeof TEXTURE_MODES)[number];

const REMOTE_TEXTURE_STYLES = ['aerial', 'topo', 'osm'] as const;
export type RemoteTextureStyle = (typeof REMOTE_TEXTURE_STYLES)[number];

export const DEFAULT_TEXTURE_MODE: TextureMode = 'landcover';

export const isRemoteTexture = (mode: TextureMode): mode is RemoteTextureStyle =>
    (REMOTE_TEXTURE_STYLES as readonly string[]).includes(mode);
