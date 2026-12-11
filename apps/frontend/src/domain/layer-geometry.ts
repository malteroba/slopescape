import type { FeatureLayer } from './feature-layers';
import type { PisteSurface } from './piste-surfaces';

/** Opaque, flat-shaded triangles, e.g. building blocks. */
export interface SolidMesh {
    /** Three xyz points per triangle (non-indexed, counter-clockwise seen from outside), in the local frame. */
    positions: Float32Array;
    /** sRGB colour of every point, rgb in 0–1. */
    colors: Float32Array;
}

/** Everything one map layer draws on the terrain, in the renderer-agnostic form the renderer understands. */
export interface LayerGeometry {
    /** Lines of constant screen width, drawn in this order. */
    lines: FeatureLayer[];
    /** Semi-transparent surfaces lying on the terrain, drawn in this order. */
    surfaces: PisteSurface[];
    solids: SolidMesh[];
}

export const layerGeometry = (parts: Partial<LayerGeometry>): LayerGeometry => ({ lines: [], surfaces: [], solids: [], ...parts });
