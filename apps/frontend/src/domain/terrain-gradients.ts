import type { TerrainModel } from './terrain-model';

/**
 * Gradient of the true elevation per vertex (central differences, one-sided at the edges), regardless of the
 * vertical exaggeration: `x` = metres up per metre east, `z` = metres up per metre south (local frame).
 */
export function terrainGradients(model: TerrainModel): { x: Float32Array; z: Float32Array } {
    const { width, height, positions, verticalExaggeration } = model;
    const gradientX = new Float32Array(width * height);
    const gradientZ = new Float32Array(width * height);
    const at = (row: number, col: number, axis: number): number => positions[(row * width + col) * 3 + axis]!;
    for (let row = 0; row < height; row++) {
        const north = Math.max(row - 1, 0);
        const south = Math.min(row + 1, height - 1);
        for (let col = 0; col < width; col++) {
            const west = Math.max(col - 1, 0);
            const east = Math.min(col + 1, width - 1);
            const dx = at(row, east, 0) - at(row, west, 0);
            const dz = at(south, col, 2) - at(north, col, 2);
            gradientX[row * width + col] = dx === 0 ? 0 : (at(row, east, 1) - at(row, west, 1)) / verticalExaggeration / dx;
            gradientZ[row * width + col] = dz === 0 ? 0 : (at(south, col, 1) - at(north, col, 1)) / verticalExaggeration / dz;
        }
    }
    return { x: gradientX, z: gradientZ };
}
