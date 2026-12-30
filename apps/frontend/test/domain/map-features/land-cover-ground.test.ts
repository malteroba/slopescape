import { describe, expect, it } from 'vitest';
import { CLIFF_COVER, GROUND_COVER_KINDS, type GroundCoverKind } from '@/domain/map-features/ground-cover';
import { type SunlitGroundStyle, facetChannels, groundFacets, groundVertices, rockAngleAt } from '@/domain/map-features/land-cover-ground';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const SIZE = 61;
/** ≈ 10 m per sample. */
const bbox = { minLon: 10, minLat: 47, maxLon: 10.0081, maxLat: 47.0055 };
/** Snow is pure red, rock pure blue, mapped scree and grassland green: every channel is the share of one of them. */
const style: SunlitGroundStyle = {
    background: 0xff0000,
    valley: 0xff0000,
    snowShade: 0xff0000,
    groundRock: 0x0000ff,
    groundRockDark: 0x0000ff,
    groundRockWarm: 0x0000ff,
    // no turf: it looks like snow unless a test colours it
    groundTurf: 0xff0000,
    sunAzimuthDegrees: 180,
    ridgeBonusDegrees: 0,
    rockThresholds: [{ fromM: 0, rockAboveDegrees: 40 }],
    colors: { scree: 0x00ff00, grassland: 0x00ff00 },
};

/** `heightAt` of metres east and south of the centre. */
function terrain(heightAt: (x: number, z: number) => number, exaggeration = 1): TerrainModel {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => heightAt(((i % SIZE) - 30) * 10, (Math.floor(i / SIZE) - 30) * 10));
    return buildTerrainModel(
        { bbox, width: SIZE, height: SIZE, values, minElevation: Math.min(...values), maxElevation: Math.max(...values) },
        new HypsometricPalette(),
        exaggeration
    );
}
const face = (degrees: number, exaggeration = 1, base = 2000): TerrainModel =>
    terrain((x) => base + x * Math.tan((degrees * Math.PI) / 180), exaggeration);
const covered = (kind: GroundCoverKind): Uint8Array => new Uint8Array(SIZE * SIZE).fill(GROUND_COVER_KINDS.indexOf(kind) + 1);

const shares = (color: number): { snow: number; mapped: number; rock: number } => ({
    snow: (color >> 16) / 255,
    mapped: ((color >> 8) & 0xff) / 255,
    rock: (color & 0xff) / 255,
});
/** Facets of the inner cells within `reachM` of the centre column (two per cell); at the edges the smoothing is cut off. */
function inner(
    model: TerrainModel,
    options: Partial<SunlitGroundStyle> = {},
    cover?: Uint8Array,
    reachM = 150
): ReturnType<typeof shares>[] {
    const colors = groundFacets(model, { ...style, ...options }, cover);
    return Array.from(colors, shares).filter((_, t) => {
        const col = Math.floor(t / 2) % (SIZE - 1);
        const row = Math.floor(t / 2 / (SIZE - 1));
        return Math.abs(col - 29.5) * 10 < reachM && row > 14 && row < 45;
    });
}

describe('groundFacets (low-poly ground, ADR-0042)', () => {
    it('colours every rendered triangle once, always the same', () => {
        const model = face(35);

        expect(groundFacets(model, style)).toHaveLength(model.indices.length / 3);
        expect(groundFacets(model, style)).toEqual(groundFacets(model, style));
    });

    it('tints the snow from the valley colour at the lowest to the background at the highest point', () => {
        const colors = groundFacets(face(20), { ...style, valley: 0x000000 });
        const row = Array.from(colors.subarray(0, 2 * (SIZE - 1)), (color) => shares(color).snow);

        expect(row[0]).toBeLessThan(0.05);
        expect(row.at(-1)).toBeGreaterThan(0.95);
        expect(row[60]).toBeCloseTo(0.5, 1);
    });

    it('shows snow well below and rock well above the rock angle, independent of the vertical exaggeration', () => {
        for (const exaggeration of [1, 2]) {
            expect(inner(face(26, exaggeration)).every(({ rock }) => rock === 0)).toBe(true);
            expect(inner(face(52, exaggeration)).every(({ rock }) => rock === 1)).toBe(true);
        }
    });

    it('takes the rock angle of the elevation', () => {
        // a massif this steep shows rock 15° earlier
        const rockThresholds = [
            { fromM: 1000, rockAboveDegrees: 70 },
            { fromM: 2500, rockAboveDegrees: 25 },
        ];
        expect(inner(face(42, 1, 500), { rockThresholds }).every(({ rock }) => rock === 0)).toBe(true);
        expect(inner(face(42, 1, 3000), { rockThresholds }).every(({ rock }) => rock === 1)).toBe(true);
    });

    it('bares ridges and keeps the snow in gullies of the same steepness', () => {
        const mean = (model: TerrainModel): number => {
            const facets = inner(model, { ridgeBonusDegrees: 15 }, undefined, 40);
            return facets.reduce((sum, { rock }) => sum + rock, 0) / facets.length;
        };
        const flank = Math.tan((42 * Math.PI) / 180);

        expect(mean(terrain((x) => 2000 - Math.abs(x) * flank))).toBeGreaterThan(mean(terrain((x) => 2000 + Math.abs(x) * flank)) + 0.2);
    });

    it('shows rock earlier in steep massifs than on single steep slopes of gentle mountains', () => {
        const flank = Math.tan((40 * Math.PI) / 180);
        // the same 40° face: endless, or a step of 100 m between level ground
        const massif = inner(
            terrain((x) => 2000 + x * flank),
            {},
            undefined,
            20
        );
        const step = inner(
            terrain((x) => 2000 + Math.min(Math.max(x, -50), 50) * flank),
            {},
            undefined,
            20
        );
        const mean = (facets: typeof massif): number => facets.reduce((sum, { rock }) => sum + rock, 0) / facets.length;

        expect(mean(massif)).toBeGreaterThan(0.9);
        expect(mean(step)).toBeLessThan(0.3);
    });

    it('lets turf show where snow slides off steep ground that is no rock', () => {
        const options = { groundTurf: 0x00ff00, rockThresholds: [{ fromM: 0, rockAboveDegrees: 90 }] };
        expect(inner(face(30), options).every(({ mapped }) => mapped === 0)).toBe(true);
        for (const { mapped, snow, rock } of inner(face(58), options)) {
            expect(rock).toBe(0);
            expect(mapped).toBeGreaterThan(0.2);
            expect(snow).toBeGreaterThan(0.2);
        }
    });

    it('does not turn single steep facets in gentle ground into rock', () => {
        // steps of 10 m, one sample wide: facets of 45° in level ground
        const rough = terrain((x, z) => 2000 + (Math.round(x / 10) % 8 === 0 && Math.round(z / 10) % 8 === 0 ? 10 : 0));

        expect(inner(rough).every(({ rock }) => rock === 0)).toBe(true);
    });

    it('shades snow turned away from the sun (south) and in hollows, and brightens edges', () => {
        const colours = { background: 0xff0000, valley: 0x800000, snowShade: 0x00ff00 };
        const mean = (
            heightAt: (x: number, z: number) => number,
            channel: 'snow' | 'mapped',
            reachM: number,
            sunAzimuthDegrees = 180
        ): number => {
            const facets = inner(terrain(heightAt), { ...colours, sunAzimuthDegrees }, undefined, reachM);
            return facets.reduce((sum, facet) => sum + facet[channel], 0) / facets.length;
        };
        const away = mean((_, z) => 2000 + z * 0.5, 'mapped', 150);
        expect(away).toBeGreaterThan(0.3);
        expect(mean((_, z) => 2000 - z * 0.5, 'mapped', 150)).toBe(0);
        // the other way round with the sun in the north
        expect(mean((_, z) => 2000 - z * 0.5, 'mapped', 150, 0)).toBeGreaterThan(0.3);

        const hollow = (x: number): number => 2000 + Math.abs(x) * 0.3;
        const edge = (x: number): number => 2000 - Math.abs(x) * 0.3;
        expect(mean(hollow, 'mapped', 20)).toBeGreaterThan(mean(edge, 'mapped', 20));
        expect(mean(edge, 'snow', 20)).toBeGreaterThan(0.9);
    });

    it('lets debris lie on the snow below rock', () => {
        // rock face of 60° above a slope of 30°
        const steep = Math.tan(Math.PI / 3);
        const gentle = Math.tan(Math.PI / 6);
        const below = (rockAboveDegrees: number): number => {
            const facets = groundFacets(
                terrain((x) => 2000 + x * (x > 0 ? steep : gentle)),
                {
                    ...style,
                    rockThresholds: [{ fromM: 0, rockAboveDegrees }],
                }
            );
            // 60 to 110 m below the foot of the face
            const rocks = Array.from(facets, shares).filter((_, t) => {
                const col = Math.floor(t / 2) % (SIZE - 1);
                const row = Math.floor(t / 2 / (SIZE - 1));
                return col >= 19 && col < 24 && row > 14 && row < 45;
            });
            return rocks.reduce((sum, { rock }) => sum + rock, 0) / rocks.length;
        };
        expect(below(60)).toBeGreaterThan(0.1);
        expect(below(90)).toBe(0);
    });

    it('shows mapped rock on gentler slopes, but keeps snow on level ground within it', () => {
        expect(inner(face(33), {}, covered('rock')).every(({ rock }) => rock === 1)).toBe(true);
        expect(inner(face(5), {}, covered('rock')).every(({ rock }) => rock === 0)).toBe(true);
    });

    it('shows the ground along cliffs as rock where it is steep, and keeps snow on level ground', () => {
        const cliff = new Uint8Array(SIZE * SIZE).fill(CLIFF_COVER);
        expect(inner(face(33), {}, cliff).every(({ rock }) => rock === 1)).toBe(true);
        expect(inner(face(5), {}, cliff).every(({ rock }) => rock === 0)).toBe(true);
    });

    it('mixes scree with snow, more of it on slopes, and colours grassland', () => {
        const level = inner(face(0), {}, covered('scree'))[0]!.mapped;
        const slope = inner(face(25), {}, covered('scree'))[0]!.mapped;
        expect(level).toBeGreaterThan(0);
        expect(slope).toBeGreaterThan(level);
        expect(slope).toBeLessThan(1);
        expect(inner(face(10), {}, covered('grassland')).every(({ mapped }) => mapped === 1)).toBe(true);
    });

    it('lays dark and light layers through a rock face', () => {
        const model = terrain((x) => 2000 + x * Math.tan((55 * Math.PI) / 180));
        const reds = inner(model, { groundRock: 0xff0000, groundRockWarm: 0xff0000, groundRockDark: 0x000000 }).map(({ snow }) => snow);

        expect(Math.max(...reds) - Math.min(...reds)).toBeGreaterThan(0.3);
    });
});

describe('groundVertices (ground of the full grid, FR-FEAT-009)', () => {
    const centre = (model: TerrainModel, cover?: Uint8Array): number[] => {
        const at = (30 * SIZE + 30) * 3;
        return Array.from(groundVertices(model, style, cover).subarray(at, at + 3));
    };

    it('has one colour per terrain sample', () => {
        expect(groundVertices(face(10), style)).toHaveLength(SIZE * SIZE * 3);
    });

    it('shows snow, rock and mapped ground like the facets', () => {
        expect(centre(face(20))).toEqual([1, 0, 0]);
        expect(centre(face(55))).toEqual([0, 0, 1]);
        expect(centre(face(10), covered('grassland'))).toEqual([0, 1, 0]);
    });
});

describe('rockAngleAt', () => {
    it('interpolates linearly between the entries and holds the first below and the last above', () => {
        const thresholds = [
            { fromM: 1000, rockAboveDegrees: 50 },
            { fromM: 2000, rockAboveDegrees: 40 },
            { fromM: 3000, rockAboveDegrees: 20 },
        ];
        expect([500, 1000, 1500, 2000, 2500, 3500].map((m) => rockAngleAt(m, thresholds))).toEqual([50, 50, 45, 40, 30, 20]);
    });
});

describe('facetChannels', () => {
    it('splits each facet colour into sRGB channels from 0 to 1', () => {
        const channels = facetChannels(Uint32Array.of(0xff8000, 0x000033));

        expect(Array.from(channels)).toEqual([1, 128 / 255, 0, 0, 0, 0.2].map((v) => Math.fround(v)));
    });
});
