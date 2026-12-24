import { describe, expect, it } from 'vitest';
import { groundRelief } from '@/domain/terrain/ground-relief';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { talus } from '@/domain/terrain/talus';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const SIZE = 61;
const CELL_M = 25;
/** 60 cells at the equator. */
const half = (30 * CELL_M) / 111_320;
const bbox = { minLon: -half, minLat: -half, maxLon: half, maxLat: half };

/** `heightAt` of metres east of the centre. */
function terrain(heightAt: (x: number) => number, exaggeration = 1): TerrainModel {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => heightAt(((i % SIZE) - 30) * CELL_M));
    return buildTerrainModel(
        { bbox, width: SIZE, height: SIZE, values, minElevation: Math.min(...values), maxElevation: Math.max(...values) },
        new HypsometricPalette(),
        exaggeration
    );
}
const slope = (degrees: number, exaggeration = 1): TerrainModel =>
    terrain((x) => 2000 + x * Math.tan((degrees * Math.PI) / 180), exaggeration);
/** Rock on the upper (eastern) side from column 40 on. */
const rockAbove = (i: number): number => (i % SIZE >= 40 ? 1 : 0);
/** Mean share of the inner rows in a column. */
function meanAt(model: TerrainModel, col: number, rockAt = rockAbove): number {
    const debris = talus(model, groundRelief(model).slopes, rockAt);
    let sum = 0;
    for (let row = 10; row < 50; row++) sum += debris.at(col, row);
    return sum / 40;
}

describe('talus (debris below rock, ADR-0042)', () => {
    it('lies below the rock and thins out downhill', () => {
        const model = slope(33);

        expect(meanAt(model, 38)).toBeGreaterThan(0.2);
        expect(meanAt(model, 34)).toBeLessThan(meanAt(model, 38));
        expect(meanAt(model, 15)).toBe(0);
    });

    it('needs rock above, not below', () => {
        expect(meanAt(slope(33), 20, () => 0)).toBe(0);
        expect(meanAt(slope(33), 50, (i) => (i % SIZE < 40 ? 1 : 0))).toBe(0);
    });

    it('stays off gentle ground', () => {
        expect(meanAt(slope(8), 38)).toBe(0);
    });

    it('does not depend on the vertical exaggeration', () => {
        expect(meanAt(slope(33, 2), 38)).toBeCloseTo(meanAt(slope(33), 38), 2);
    });

    it('handles flat ground', () => {
        const flat = terrain(() => 1000);
        expect(talus(flat, groundRelief(flat).slopes, () => 1).at(60, 60)).toBe(0);
    });
});
