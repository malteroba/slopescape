import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/shared/geo';
import { slopeColor, slopeColors, slopeDegrees } from '@/domain/style/slope';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const classes = [
    { minDegrees: 0, color: 0xffffff },
    { minDegrees: 30, color: 0xff0000 },
    { minDegrees: 35, color: 0x00ff00 },
    { minDegrees: 40, color: 0x0000ff },
];

/** Grid rising eastwards by `rise` metres per cell. */
function eastRamp(rise: number, width = 4, height = 3): ElevationGrid {
    const values = Float32Array.from({ length: width * height }, (_, i) => 1000 + (i % width) * rise);
    return { bbox, width, height, values, minElevation: 1000, maxElevation: 1000 + (width - 1) * rise };
}

describe('slopeColor', () => {
    it.each([
        [0, [1, 1, 1]],
        [29.9, [1, 1, 1]],
        [30, [1, 0, 0]],
        [37, [0, 1, 0]],
        [40, [0, 0, 1]],
        [70, [0, 0, 1]],
    ])('colours %f° as %j', (degrees, rgb) => {
        expect(slopeColor(degrees, { classes, gradient: false })).toEqual(rgb);
    });

    it.each([
        [0, [1, 1, 1]],
        [15, [1, 0.5, 0.5]],
        [30, [1, 0, 0]],
        [32.5, [0.5, 0.5, 0]],
        [70, [0, 0, 1]],
    ])('blends %f° to %j with a gradient', (degrees, rgb) => {
        const color = slopeColor(degrees, { classes, gradient: true });
        color.forEach((channel, i) => expect(channel).toBeCloseTo(rgb[i]!, 6));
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

        const colors = slopeColors(model, { classes, gradient: false });

        expect(colors).toHaveLength(model.width * model.height * 3);
        expect(Array.from(colors.slice(0, 3))).toEqual([1, 1, 1]);
    });
});
