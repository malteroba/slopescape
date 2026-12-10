import type { Rgb } from './hypsometric-palette';
import type { TerrainModel } from './terrain-model';

export interface SlopeClass {
    /** Lower bound in degrees (inclusive). */
    minDegrees: number;
    color: Rgb;
}

/** Classic avalanche / ski-touring slope classes. */
export const SLOPE_CLASSES: readonly SlopeClass[] = [
    { minDegrees: 0, color: [0.96, 0.96, 0.96] },
    { minDegrees: 30, color: [1, 0.87, 0.2] },
    { minDegrees: 35, color: [1, 0.55, 0.1] },
    { minDegrees: 40, color: [0.85, 0.12, 0.12] },
];

export function slopeColor(degrees: number): Rgb {
    let color = SLOPE_CLASSES[0]!.color;
    for (const slopeClass of SLOPE_CLASSES) {
        if (degrees >= slopeClass.minDegrees) color = slopeClass.color;
    }
    return color;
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
export function slopeColors(model: TerrainModel): Float32Array {
    const slopes = slopeDegrees(model);
    const colors = new Float32Array(slopes.length * 3);
    slopes.forEach((degrees, i) => colors.set(slopeColor(degrees), i * 3));
    return colors;
}
