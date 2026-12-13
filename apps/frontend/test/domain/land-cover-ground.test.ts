import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { type GroundStyle, crestDegrees, facetChannels, groundFacets, groundImage, rockThresholdsAt } from '@/domain/land-cover-ground';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const style: GroundStyle = {
    background: 0xffffff,
    valley: 0x808080,
    // the same angles at every elevation unless a test sets more entries
    rockThresholds: [{ fromM: 0, rockAboveDegrees: 40, ridgeRockDegrees: 55 }],
    groundRock: 0x000000,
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

    it('computes only the given samples, the same as for the whole grid', () => {
        const model = ridge(35);
        const all = crestDegrees(model);
        const some = crestDegrees(model, Uint32Array.of(5 + 2, 5 + 2, 5 + 3));
        expect(Array.from(some)).toEqual(Array.from(all).map((value, i) => (i === 5 + 2 || i === 5 + 3 ? value : 0)));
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

describe('groundFacets (low-poly ground, ADR-0023)', () => {
    const colorsOf = (model: TerrainModel): number[] => Array.from(groundFacets(model, style));
    const corners = (model: TerrainModel, t: number): number[] => [0, 1, 2].map((k) => model.indices[3 * t + k]!);

    it('colours every rendered triangle once', () => {
        const model = buildTerrainModel(eastRamp(10, 4, 3), new HypsometricPalette());

        expect(groundFacets(model, style)).toHaveLength(model.indices.length / 3);
    });

    it('tints the snow by the mean elevation of each triangle, without rock below the rock angle', () => {
        // ≈ 30° slope: grey between the valley colour (0x80) and the background (0xff), lighter higher up
        const model = buildTerrainModel(eastRamp(1100), new HypsometricPalette());
        const colors = colorsOf(model);
        const grey = (color: number): number => color & 0xff;

        for (const color of colors) {
            expect(color).toBe(grey(color) * 0x010101);
            expect(grey(color)).toBeGreaterThan(0x80);
            expect(grey(color)).toBeLessThan(0xff);
        }
        const west = colors.filter((_, t) => Math.max(...corners(model, t).map((v) => v % 3)) === 1);
        const east = colors.filter((_, t) => Math.min(...corners(model, t).map((v) => v % 3)) === 1);
        expect(Math.max(...west.map(grey))).toBeLessThan(Math.min(...east.map(grey)));
    });

    it('shows rock on triangles steeper than the rock angle, independent of the vertical exaggeration', () => {
        for (const exaggeration of [1, 2]) {
            expect(new Set(colorsOf(buildTerrainModel(eastRamp(3300), new HypsometricPalette(), exaggeration)))).toEqual(new Set([0]));
        }
    });

    it('shows rock on the triangles along a sharp crest edge, snow on the flanks', () => {
        // north-south crest along column 2 of a 5 × 5 grid; flanks of 35° (below the rock angle) meet at 70° (above
        // the crest angle); its inner samples 7, 12 and 17 have neighbours on both sides
        const flat = buildTerrainModel(eastRamp(0, 5, 5), new HypsometricPalette());
        const rise = ((flat.bounds.max.x - flat.bounds.min.x) / 4) * Math.tan((35 * Math.PI) / 180);
        const values = Float32Array.from({ length: 25 }, (_, i) => 1000 + (2 - Math.abs((i % 5) - 2)) * rise);
        const model = buildTerrainModel(
            { bbox, width: 5, height: 5, values, minElevation: 1000, maxElevation: 1000 + 2 * rise },
            new HypsometricPalette()
        );
        const colors = colorsOf(model);
        const crestCorners = colors.map((_, t) => corners(model, t).filter((v) => [7, 12, 17].includes(v)).length);

        colors.forEach((color, t) => expect(color === 0, `triangle ${t}`).toBe(crestCorners[t]! >= 2));
        expect(crestCorners.some((n) => n >= 2)).toBe(true);
    });
});

describe('rock angles by elevation (rockThresholds)', () => {
    const high: GroundStyle = {
        ...style,
        rockThresholds: [
            { fromM: 1800, rockAboveDegrees: 40, ridgeRockDegrees: 55 },
            { fromM: 2600, rockAboveDegrees: 30, ridgeRockDegrees: 45 },
        ],
    };

    it('interpolates linearly between the entries and holds the first below and the last above', () => {
        expect([1000, 1800, 2200, 2600, 3500].map((m) => rockThresholdsAt(m, high.rockThresholds))).toEqual([
            { rockAboveDegrees: 40, ridgeRockDegrees: 55 },
            { rockAboveDegrees: 40, ridgeRockDegrees: 55 },
            { rockAboveDegrees: 35, ridgeRockDegrees: 50 },
            { rockAboveDegrees: 30, ridgeRockDegrees: 45 },
            { rockAboveDegrees: 30, ridgeRockDegrees: 45 },
        ]);
    });

    it('supports more than two entries', () => {
        const three = [
            { fromM: 1000, rockAboveDegrees: 50, ridgeRockDegrees: 60 },
            { fromM: 2000, rockAboveDegrees: 40, ridgeRockDegrees: 50 },
            { fromM: 3000, rockAboveDegrees: 20, ridgeRockDegrees: 30 },
        ];
        expect(rockThresholdsAt(1500, three)).toEqual({ rockAboveDegrees: 45, ridgeRockDegrees: 55 });
        expect(rockThresholdsAt(2500, three)).toEqual({ rockAboveDegrees: 30, ridgeRockDegrees: 40 });
    });

    it('shows rock on a 35° slope high up, but not low down', () => {
        // ≈ 35° (cells ≈ 2.5 km wide): between the rock angle 40° and 40° − 10°
        const slope = (base: number): ElevationGrid => {
            const ramp = eastRamp(1760);
            return { ...ramp, values: ramp.values.map((v) => v - 1000 + base) };
        };
        const rock = (base: number, exaggeration = 1): boolean[] =>
            Array.from(groundFacets(buildTerrainModel(slope(base), new HypsometricPalette(), exaggeration), high), (c) => c === 0);

        // the ramp rises by 3.5 km: entirely below 1800 m from −2000 m, entirely above 2600 m from 3000 m
        expect(rock(-2000).some(Boolean)).toBe(false);
        expect(rock(3000).every(Boolean)).toBe(true);
        expect(rock(3000, 2).every(Boolean)).toBe(true);
        const image = groundImage(buildTerrainModel(slope(3000), new HypsometricPalette()), high);
        expect(Array.from(image.data.subarray(4, 7))).toEqual([0, 0, 0]);
    });

    it('lowers the crest angle too', () => {
        // a crest of 50° (below 55°) counts above 2600 m (55° − 10°)
        const flat = buildTerrainModel(eastRamp(0, 5, 5), new HypsometricPalette());
        const rise = ((flat.bounds.max.x - flat.bounds.min.x) / 4) * Math.tan((25 * Math.PI) / 180);
        const crestAt = (base: number): boolean => {
            const values = Float32Array.from({ length: 25 }, (_, i) => base + (2 - Math.abs((i % 5) - 2)) * rise);
            const model = buildTerrainModel(
                { bbox, width: 5, height: 5, values, minElevation: base, maxElevation: base + 2 * rise },
                new HypsometricPalette()
            );
            const crestOnly = high.rockThresholds.map((entry) => ({ ...entry, rockAboveDegrees: 89 }));
            return Array.from(groundFacets(model, { ...high, rockThresholds: crestOnly })).some((c) => c === 0);
        };

        expect(crestAt(500)).toBe(false);
        expect(crestAt(3000)).toBe(true);
    });
});

describe('facetChannels', () => {
    it('splits each facet colour into sRGB channels from 0 to 1', () => {
        const channels = facetChannels(Uint32Array.of(0xff8000, 0x000033));

        expect(Array.from(channels)).toEqual([1, 128 / 255, 0, 0, 0, 0.2].map((v) => Math.fround(v)));
    });
});
