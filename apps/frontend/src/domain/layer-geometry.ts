import type { LiftStationOutline } from './building-blocks';
import type { DrapedSurface } from './draped-surface';
import type { FeatureTarget } from './feature-info';
import type { FeatureLayer } from './feature-layers';
import type { Vec3 } from './geo';
import type { Label } from './labels';
import type { SnowCover } from './snow';

/** Opaque, flat-shaded triangles, e.g. building blocks. */
export interface SolidMesh {
    /** Three xyz points per triangle (non-indexed, counter-clockwise seen from outside), in the local frame. */
    positions: Float32Array;
    /** sRGB colour of every point, rgb in 0–1. */
    colors: Float32Array;
    /** First vertex of every object (ascending), if the mesh is made of separate objects such as boulders. */
    objectStarts?: Uint32Array;
    /**
     * Three vertex indices per triangle, if points are shared between triangles (cliff faces); `positions`
     * then holds every point once. Not combined with `objectStarts`.
     */
    indices?: Uint32Array;
    /** Snow on the upward faces (winter look). */
    snow?: SnowCover;
}

/** Small objects of one tile; hidden while the camera is farther than `maxDistance` from `min`–`max`. */
export interface SolidTile {
    mesh: SolidMesh;
    min: Vec3;
    max: Vec3;
    maxDistance: number;
}

/** Everything one map layer draws on the terrain, in the renderer-agnostic form the renderer understands. */
export interface LayerGeometry {
    /** Lines of constant screen width, drawn in this order. */
    lines: FeatureLayer[];
    /** Semi-transparent surfaces lying on the terrain, drawn in this order. */
    surfaces: DrapedSurface[];
    solids: SolidMesh[];
    /**
     * Added ground, e.g. around tunnel portals: three xyz points per triangle (counter-clockwise seen from outside), drawn
     * like the terrain at the same place, whatever that shows.
     */
    ground: Float32Array;
    /** Opaque small objects, shown only near the camera. */
    smallObjects: SolidTile[];
    /** Flags naming peaks and places, drawn by the renderer as screen-aligned overlays. */
    labels: Label[];
    /** Lifts and runs the pointer can hover and select (FR-FEAT-008). */
    targets: FeatureTarget[];
    /** Lift stations, highlighted together with their lift. */
    liftStations: LiftStationOutline[];
}

export const layerGeometry = (parts: Partial<LayerGeometry>): LayerGeometry => ({
    lines: [],
    surfaces: [],
    solids: [],
    ground: new Float32Array(),
    smallObjects: [],
    labels: [],
    targets: [],
    liftStations: [],
    ...parts,
});
