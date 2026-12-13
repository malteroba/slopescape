import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { type GroundStyle, crestDegrees, groundImage } from '@/domain/land-cover-ground';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const style: GroundStyle = {
    background: 0xffffff,
    valley: 0x808080,
    rockAboveDegrees: 40,
    ridgeRockDegrees: 55,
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

/** A north-south ridge along the middle column: falling by `fall`° to the west and east (5 × 3 samples). */
function ridge(fall: number, exaggeration = 1): TerrainModel {
    const flat = buildTerrainModel(eastRamp(0, 5, 3), new HypsometricPalette());
    const cellM = (flat.bounds.max.x - flat.bounds.min.x) / 4;
    const rise = cellM * Math.tan((fall * Math.PI) / 180);
    const values = Float32Array.from({ length: 15 }, (_, i) => 1000 + (2 - Math.abs((i % 5) - 2)) * rise);
    return buildTerrainModel(
        { bbox, width: 5, height: 3, values, minElevation: 1000, maxElevation: 1000 + 2 * rise },
        new HypsometricPalette(),
        exaggeration
    );
}

describe('crestDegrees', () => {
    it('sums the fall angles to both sides of a crest, independent of the vertical exaggeration', () => {
        for (const exaggeration of [1, 3]) expect(crestDegrees(ridge(35, exaggeration))[5 + 2]).toBeCloseTo(70, 3);
    });

    it('is 0 on flanks, even slopes and in gullies', () => {
        const crests = crestDegrees(ridge(35));
        expect(crests[5 + 1]).toBe(0);
        const values = Float32Array.from({ length: 15 }, (_, i) => 1000 + Math.abs((i % 5) - 2) * 100);
        const gully = buildTerrainModel({ ...eastRamp(0, 5, 3), values, maxElevation: 1200 }, new HypsometricPalette());
        expect(crestDegrees(gully)[5 + 2]).toBe(0);
        expect(crestDegrees(buildTerrainModel(eastRamp(3300, 5, 3), new HypsometricPalette()))[5 + 2]).toBe(0);
    });
});

describe('groundImage on crests', () => {
    const pixel = (fall: number): number[] => Array.from(groundImage(ridge(fall), style).data.subarray((5 + 2) * 4, (5 + 2) * 4 + 4));

    it('shows rock on crests sharper than ridgeRockDegrees, even where the slope itself is gentle', () => {
        expect(pixel(35)).toEqual([0, 0, 0, 255]);
    });

    it('keeps snow on rounded ridges', () => {
        expect(pixel(15)).toEqual([255, 255, 255, 255]);
    });
});
