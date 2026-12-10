import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { SLOPE_CLASSES, slopeColor, slopeColors, slopeDegrees } from '@/domain/slope';
import { buildTerrainModel } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

/** Grid rising eastwards by `rise` metres per cell. */
function eastRamp(rise: number, width = 4, height = 3): ElevationGrid {
    const values = Float32Array.from({ length: width * height }, (_, i) => 1000 + (i % width) * rise);
    return { bbox, width, height, values, minElevation: 1000, maxElevation: 1000 + (width - 1) * rise };
}

describe('slopeColor', () => {
    it.each([
        [0, 0],
        [29.9, 0],
        [30, 1],
        [37, 2],
        [40, 3],
        [70, 3],
    ])('classifies %f° as class %i', (degrees, index) => {
        expect(slopeColor(degrees)).toBe(SLOPE_CLASSES[index]!.color);
    });
});

describe('slopeDegrees', () => {
    const palette = new HypsometricPalette();

    it('is zero on flat terrain', () => {
        const model = buildTerrainModel(eastRamp(0), palette);

        expect(Array.from(slopeDegrees(model))).toEqual(new Array(12).fill(0));
    });

    it('measures the true slope regardless of the vertical exaggeration', () => {
        const flat = buildTerrainModel(eastRamp(0), palette);
        const cellWidth = flat.positions[3]! - flat.positions[0]!;
        const grid = eastRamp(cellWidth); // 45°

        for (const exaggeration of [1, 2.5]) {
            const slopes = slopeDegrees(buildTerrainModel(grid, palette, exaggeration));
            for (const slope of slopes) expect(slope).toBeCloseTo(45, 1);
        }
    });

    it('colours every vertex', () => {
        const model = buildTerrainModel(eastRamp(0), palette);

        const colors = slopeColors(model);

        expect(colors).toHaveLength(model.width * model.height * 3);
        expect(Array.from(colors.slice(0, 3))).toEqual(Array.from(new Float32Array(SLOPE_CLASSES[0]!.color)));
    });
});
