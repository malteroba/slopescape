/** sRGB colour as `0xRRGGBB`. */
export type HexColor = number;

/** sRGB components in 0–1. */
export function hexToRgb(color: HexColor): [number, number, number] {
    return [((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255];
}

export type Rgb = readonly [number, number, number];

/** A colour made brighter or darker by `factor`. */
export const shaded = (rgb: Rgb, factor: number): Rgb => [
    Math.min(rgb[0] * factor, 1),
    Math.min(rgb[1] * factor, 1),
    Math.min(rgb[2] * factor, 1),
];
