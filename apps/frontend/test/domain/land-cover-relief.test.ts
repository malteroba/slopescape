import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { type GroundStyle, groundImage, hillshadeImage } from '@/domain/land-cover-relief';
import { buildTerrainModel } from '@/domain/terrain-model';

// about 76 m × 111 m per cell
const bbox = { minLon: 10, minLat: 47, maxLon: 10.004, maxLat: 47.003 };

function model(elevation: (col: number, row: number) => number, verticalExaggeration = 1): ReturnType<typeof buildTerrainModel> {
    const width = 4;
    const height = 3;
    const values = Float32Array.from({ length: width * height }, (_, i) => elevation(i % width, Math.floor(i / width)));
    const grid: ElevationGrid = { bbox, width, height, values, minElevation: Math.min(...values), maxElevation: Math.max(...values) };
    return buildTerrainModel(grid, new HypsometricPalette(), verticalExaggeration);
}

const style: GroundStyle = {
    background: 0xffffff,
    colors: { grassland: 0xc0c0c0, scree: 0x808080, rock: 0x000000 },
    screeAboveM: 2300,
    ridgeRockAboveM: 2000,
    rockAboveDegrees: 40,
};

const pixel = (image: { data: Uint8ClampedArray }, index: number): number[] => Array.from(image.data.slice(index * 4, index * 4 + 4));

/** Ground colour of sample `index` (row by row) of a 4 × 3 grid. */
const groundAt = (elevation: (col: number, row: number) => number, index: number, exaggeration = 1): number[] =>
    pixel(groundImage(model(elevation, exaggeration), style), index);

describe('groundImage (unmapped ground from the DEM)', () => {
    it('has one pixel per grid sample at scale 1', () => {
        const image = groundImage(
            model(() => 1800),
            style
        );
        expect([image.width, image.height, image.data.length]).toEqual([4, 3, 48]);
    });

    it('shades the snow from the grassland tint at the lowest point to white at the scree line', () => {
        // a gentle slope (15°) rising 20 m per column from 1300 m
        const greys = [0, 1, 2, 3].map((col) => groundAt((c) => 1300 + c * 20, 4 + col)[0]!);

        expect(greys[0]).toBe(0xc0);
        expect(greys[1]).toBeGreaterThan(greys[0]!);
        expect(greys[3]).toBeGreaterThan(greys[2]!);
        expect(greys[3]).toBeLessThan(255);
    });

    it('shows scree above the scree line', () => {
        expect(groundAt(() => 2800, 5)).toEqual([128, 128, 128, 255]);
    });

    it('shows rock on steep ground, measured on the true elevation', () => {
        // 200 m rise per 76 m cell ≈ 69°
        expect(groundAt((col) => 1800 + col * 200, 5)).toEqual([0, 0, 0, 255]);
        expect(groundAt((col) => 1800 + col * 20, 5, 3)[0]).toBeGreaterThan(0xc0);
    });

    it('shows rock on ridges above the ridge line only, even where they are not steep', () => {
        // a ridge along column 1, 20 m above its flanks (≈ 15° slopes)
        const ridge = (base: number) => (col: number) => base + (col === 1 ? 20 : 0);

        expect(groundAt(ridge(2100), 5)).toEqual([0, 0, 0, 255]);
        expect(groundAt(ridge(2100), 7)[0]).toBeGreaterThan(0);
        expect(groundAt(ridge(1800), 5)[0]).toBeGreaterThan(0xc0);
    });

    it('classifies interpolated pixels, so the rock border runs sharply between the samples', () => {
        // 30° west of column 1, 60° east of it: 40° is reached between the samples
        const rise = (degrees: number): number => Math.tan((degrees * Math.PI) / 180) * 76;
        const elevation = (col: number): number => 1800 + (col <= 1 ? col * rise(30) : rise(30) + (col - 1) * rise(60));
        const image = groundImage(model(elevation), style, 4);
        const row = Array.from({ length: image.width }, (_, x) => pixel(image, 5 * image.width + x)[0]);

        expect([image.width, image.height]).toEqual([16, 12]);
        expect(row[0]).not.toBe(0);
        expect(row.at(-1)).toBe(0);
        // rock or not, at most two pixels in between
        expect(row.filter((r) => r !== 0 && r !== row[0]).length).toBeLessThanOrEqual(2);
    });

    it('stays within 1.5 million pixels for large grids', () => {
        const width = 700;
        const height = 600;
        const values = new Float32Array(width * height).fill(1800);
        const big = buildTerrainModel({ bbox, width, height, values, minElevation: 1800, maxElevation: 1800 }, new HypsometricPalette());

        // 4 × 4 would be 6.7 M pixels
        expect(groundImage(big, style, 4).width).toBe(width);
    });
});

describe('hillshadeImage', () => {
    it('is neutral grey on flat ground and without strength', () => {
        expect(
            pixel(
                hillshadeImage(
                    model(() => 1800),
                    0.5
                ),
                5
            )
        ).toEqual([128, 128, 128, 255]);
        expect(
            pixel(
                hillshadeImage(
                    model((col) => 1800 + col * 50),
                    0
                ),
                5
            )
        ).toEqual([128, 128, 128, 255]);
    });

    it('lightens slopes facing the sun in the north-west and darkens the others', () => {
        const [facingWest] = pixel(
            hillshadeImage(
                model((col) => 1800 + col * 50),
                0.5
            ),
            5
        );
        const [facingEast] = pixel(
            hillshadeImage(
                model((col) => 1800 - col * 50),
                0.5
            ),
            5
        );
        const [facingNorth] = pixel(
            hillshadeImage(
                model((_, row) => 1800 + row * 50),
                0.5
            ),
            5
        );

        expect(facingWest).toBeGreaterThan(128);
        expect(facingNorth).toBeGreaterThan(128);
        expect(facingEast).toBeLessThan(128);
    });
});
