import type { Vec3 } from '@/domain/shared/geo';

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
    /** Lies flat on the terrain, runs or roads: drawn over them from afar too, where the depth is too coarse to tell them apart. */
    onGround?: true;
}

/** Small objects of one tile; hidden while the camera is farther than `maxDistance` from `min`–`max`. */
export interface SolidTile {
    mesh: SolidMesh;
    min: Vec3;
    max: Vec3;
    maxDistance: number;
}

/** Snow lying on the upward faces of a solid (roofs, the forest canopy, boulders), drawn by the renderer per face. */
export interface SnowCover {
    /** How much of the face colour the snow replaces on flat faces, 0–1. */
    amount: number;
    /** sRGB, rgb in 0–1. */
    color: readonly [number, number, number];
    fullBelowDegrees: number;
    noneAboveDegrees: number;
}
