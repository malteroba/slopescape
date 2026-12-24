import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import { type HexColor, hexToRgb } from '@/domain/shared/color';

/** Faces up to this slope are fully snow-covered; the cover fades out until `SNOW_NONE_ABOVE_DEGREES`. */
export const SNOW_FULL_BELOW_DEGREES = 25;
/** Steeper faces (walls, tree cones) stay free of snow. */
export const SNOW_NONE_ABOVE_DEGREES = 50;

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
