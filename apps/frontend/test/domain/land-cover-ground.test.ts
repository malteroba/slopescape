import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { type GroundStyle, groundImage } from '@/domain/land-cover-ground';
import { buildTerrainModel } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const style: GroundStyle = {
    background: 0xffffff,
    valley: 0x808080,
    rockAboveDegrees: 40,
    colors: { rock: 0x000000 },
};

/** Grid rising eastwards by `rise` metres per cell (≈ 1.9 km). */
function eastRamp(rise: number, width = 3, height = 2): ElevationGrid {
    const values = Float32Array.from({ length: width * height }, (_, i) => 1000 + (i % width) * rise);
    return { bbox, width, height, values, minElevation: 1000, maxElevation: 1000 + (width - 1) * rise };
}

function pixels(grid: ElevationGrid, exaggeration = 1): number[][] {
    const { width, height, data } = groundImage(buildTerrainModel(grid, new HypsometricPalette(), exaggeration), style);
    return Array.from({ length: width * height }, (_, i) => Array.from(data.subarray(i * 4, i * 4 + 4)));
}

describe('groundImage (unmapped ground, FR-FEAT-009)', () => {
    it('has one pixel per terrain sample', () => {
        const image = groundImage(buildTerrainModel(eastRamp(10, 4, 3), new HypsometricPalette()), style);
        expect([image.width, image.height, image.data.length]).toEqual([4, 3, 48]);
    });

    it('shades the snow from the valley colour at the lowest to the background at the highest point', () => {
        const [low, middle, high] = pixels(eastRamp(10));
        expect(low).toEqual([128, 128, 128, 255]);
        expect(middle).toEqual([192, 192, 192, 255]);
        expect(high).toEqual([255, 255, 255, 255]);
    });

    it('shows the background on flat ground', () => {
        expect(pixels(eastRamp(0))[0]).toEqual([255, 255, 255, 255]);
    });

    it('shows rock above the rock angle, independent of the vertical exaggeration', () => {
        // ≈ 60° slope
        for (const exaggeration of [1, 2]) expect(pixels(eastRamp(3300), exaggeration)[1]).toEqual([0, 0, 0, 255]);
    });

    it('keeps snow below the rock angle', () => {
        // ≈ 30° slope: halfway in elevation, no rock
        expect(pixels(eastRamp(1100))[1]).toEqual([192, 192, 192, 255]);
    });
});
