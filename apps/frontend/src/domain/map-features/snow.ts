import type { SnowCover, SolidMesh } from '@/domain/geometry/solid-mesh';
import { type HexColor, hexToRgb } from '@/domain/shared/color';

/** Faces up to this slope are fully snow-covered; the cover fades out until `SNOW_NONE_ABOVE_DEGREES`. */
export const SNOW_FULL_BELOW_DEGREES = 25;
/** Steeper faces (walls, tree cones) stay free of snow. */
export const SNOW_NONE_ABOVE_DEGREES = 50;

/** Snow replacing `amount` (0–1) of the colour of flat faces. */
export function snowCover(amount: number, color: HexColor): SnowCover {
    return {
        amount,
        color: hexToRgb(color),
        fullBelowDegrees: SNOW_FULL_BELOW_DEGREES,
        noneAboveDegrees: SNOW_NONE_ABOVE_DEGREES,
    };
}

/** `mesh` with snow on its upward faces; unchanged for an amount of 0. */
export function withSnow(mesh: SolidMesh, amount: number, color: HexColor): SolidMesh {
    if (amount <= 0) return mesh;
    return { ...mesh, snow: snowCover(amount, color) };
}
