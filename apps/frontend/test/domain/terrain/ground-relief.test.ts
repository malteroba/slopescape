import { describe, expect, it } from 'vitest';
import { groundRelief } from '@/domain/terrain/ground-relief';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const SIZE = 61;
/** ≈ 10 m per sample. */
const bbox = { minLon: 10, minLat: 47, maxLon: 10.0081, maxLat: 47.0055 };

function terrain(heightAt: (x: number, z: number) => number, exaggeration = 1): TerrainModel {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => heightAt(((i % SIZE) - 30) * 10, (Math.floor(i / SIZE) - 30) * 10));
    return buildTerrainModel(
        { bbox, width: SIZE, height: SIZE, values, minElevation: Math.min(...values), maxElevation: Math.max(...values) },
        new HypsometricPalette(),
        exaggeration
    );
}
const centre = 30 * SIZE + 30;

describe('groundRelief', () => {
    it('measures the slope of an even face in degrees, independent of the vertical exaggeration', () => {
        for (const exaggeration of [1, 2]) {
            const { slopes, exposures } = groundRelief(terrain((x) => 2000 + x, exaggeration));
            expect(slopes[centre]).toBeCloseTo(45, 0);
            expect(exposures[centre]).toBeCloseTo(0, 3);
        }
    });

    it('does not let a single rough sample change the slope of its face much', () => {
        const bump = groundRelief(terrain((x, z) => 2000 + (x === 10 && z === 0 ? 10 : 0)));
        expect(bump.slopes[centre]!).toBeLessThan(5);
    });

    it('tells ridges (positive) from gullies (negative)', () => {
        const ridge = groundRelief(terrain((x) => 2000 - Math.abs(x) * 0.7)).exposures[centre]!;
        const gully = groundRelief(terrain((x) => 2000 + Math.abs(x) * 0.7)).exposures[centre]!;
        expect(ridge).toBeGreaterThan(0.2);
        expect(gully).toBeCloseTo(-ridge, 3);
    });

    it('averages the slope over the mountain', () => {
        const step = groundRelief(terrain((x) => 2000 + Math.min(Math.max(x, -50), 50)));
        expect(step.slopes[centre]!).toBeGreaterThan(35);
        expect(step.massifSlopes[centre]!).toBeLessThan(20);
        expect(groundRelief(terrain((x) => 2000 + x)).massifSlopes[centre]!).toBeGreaterThan(40);
    });

    it('measures an even slope the same up to the edges', () => {
        const { slopes, exposures } = groundRelief(terrain((x) => 2000 + x));
        for (const exposure of exposures) expect(Math.abs(exposure)).toBeLessThan(0.01);
        expect(slopes[0]!).toBeCloseTo(slopes[centre]!, 0);
    });

    it('handles grids smaller than its radius', () => {
        const values = Float32Array.of(1000, 1010, 1020, 1000, 1010, 1020);
        const model = buildTerrainModel(
            { bbox, width: 3, height: 2, values, minElevation: 1000, maxElevation: 1020 },
            new HypsometricPalette()
        );
        expect(Array.from(groundRelief(model).slopes).every(Number.isFinite)).toBe(true);
    });
});
