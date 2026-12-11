import type { Rgb } from './hypsometric-palette';
import { DEFAULT_RENDERING_STYLE, type SlopeClass } from './rendering-style';
import type { TerrainModel } from './terrain-model';

export interface SlopePalette {
    /** Sorted ascending by lower bound, the first starts at 0°. */
    classes: readonly SlopeClass[];
    /** Blend linearly from each class's lower bound to the next one; above the last bound its colour stays. */
    gradient: boolean;
}

const DEFAULT_SLOPE_PALETTE: SlopePalette = {
    classes: DEFAULT_RENDERING_STYLE.terrain.slopeColors,
    gradient: DEFAULT_RENDERING_STYLE.terrain.slopeGradient,
};

/** Colour of the class with the highest lower bound ≤ `degrees`, or blended towards the next class. */
export function slopeColor(degrees: number, { classes, gradient }: SlopePalette = DEFAULT_SLOPE_PALETTE): Rgb {
    let index = 0;
    while (index + 1 < classes.length && degrees >= classes[index + 1]!.minDegrees) index++;
    const lower = classes[index]!;
    const upper = classes[index + 1];
    if (!gradient || !upper) return rgb(lower.color);
    const t = Math.max(0, (degrees - lower.minDegrees) / (upper.minDegrees - lower.minDegrees));
    const [r0, g0, b0] = rgb(lower.color);
    const [r1, g1, b1] = rgb(upper.color);
    return [r0 + (r1 - r0) * t, g0 + (g1 - g0) * t, b0 + (b1 - b0) * t];
}

function rgb(color: number): Rgb {
    return [((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255];
}

/**
 * Slope angle in degrees per vertex (central differences, one-sided at the edges),
 * measured on the true elevation regardless of the vertical exaggeration.
 */
export function slopeDegrees(model: TerrainModel): Float32Array {
    const { width, height, positions, verticalExaggeration } = model;
    const slopes = new Float32Array(width * height);
    const at = (row: number, col: number, axis: number): number => positions[(row * width + col) * 3 + axis]!;
    for (let row = 0; row < height; row++) {
        const north = Math.max(row - 1, 0);
        const south = Math.min(row + 1, height - 1);
        for (let col = 0; col < width; col++) {
            const west = Math.max(col - 1, 0);
            const east = Math.min(col + 1, width - 1);
            const dx = at(row, east, 0) - at(row, west, 0);
            const dz = at(south, col, 2) - at(north, col, 2);
            const gx = dx === 0 ? 0 : (at(row, east, 1) - at(row, west, 1)) / verticalExaggeration / dx;
            const gz = dz === 0 ? 0 : (at(south, col, 1) - at(north, col, 1)) / verticalExaggeration / dz;
            slopes[row * width + col] = (Math.atan(Math.hypot(gx, gz)) * 180) / Math.PI;
        }
    }
    return slopes;
}

/** RGB vertex colours (0–1) by slope class. */
export function slopeColors(model: TerrainModel, palette: SlopePalette = DEFAULT_SLOPE_PALETTE): Float32Array {
    const slopes = slopeDegrees(model);
    const colors = new Float32Array(slopes.length * 3);
    slopes.forEach((degrees, i) => colors.set(slopeColor(degrees, palette), i * 3));
    return colors;
}
