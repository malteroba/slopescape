import type { SolidMesh } from './layer-geometry';
import type { HexColor } from './rendering-style';
import { hexToRgb } from './ski-feature-style';

/** Faces up to this slope are fully snow-covered; the cover fades out until `SNOW_NONE_ABOVE_DEGREES`. */
export const SNOW_FULL_BELOW_DEGREES = 25;
/** Steeper faces (walls, tree cones) stay free of snow. */
export const SNOW_NONE_ABOVE_DEGREES = 50;

/** Snow lying on the upward faces of a solid (roofs, the forest canopy, boulders), drawn by the renderer per face. */
export interface SnowCover {
    /** How much of the face colour the snow replaces on flat faces, 0–1. */
    amount: number;
    /** sRGB, rgb in 0–1. */
    color: readonly [number, number, number];
    fullBelowDegrees: number;
    noneAboveDegrees: number;
}

/** `mesh` with snow on its upward faces; unchanged for an amount of 0. */
export function withSnow(mesh: SolidMesh, amount: number, color: HexColor): SolidMesh {
    if (amount <= 0) return mesh;
    return {
        ...mesh,
        snow: {
            amount,
            color: hexToRgb(color),
            fullBelowDegrees: SNOW_FULL_BELOW_DEGREES,
            noneAboveDegrees: SNOW_NONE_ABOVE_DEGREES,
        },
    };
}
