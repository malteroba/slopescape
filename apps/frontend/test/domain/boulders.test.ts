import { describe, expect, it } from 'vitest';
import { buildBoulders, insideRings } from '@/domain/boulders';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import type { LandCoverFeature } from '@/domain/land-cover';
import { LocalProjection } from '@/domain/local-projection';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import { buildTerrainModel } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const size = 9;
const grid: ElevationGrid = {
    bbox,
    width: size,
    height: size,
    values: Float32Array.from({ length: size * size }, (_, i) => 1000 + (i % size) * 50),
    minElevation: 1000,
    maxElevation: 1400,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const style = DEFAULT_RENDERING_STYLE.rocks;
const projection = new LocalProjection(model.origin);
/** A waist ring of five corners, each with an upper and a lower triangle. */
const TRIANGLES_PER_BOULDER = 10;

const square = { minLon: 9.88, minLat: 47.3, maxLon: 9.882, maxLat: 47.3015 };
const area = (kind: 'rock' | 'scree' | 'forest', box = square): LandCoverFeature => ({
    id: `way/${kind}`,
    type: 'area',
    kind,
    rings: [
        [
            { lon: box.minLon, lat: box.minLat },
            { lon: box.maxLon, lat: box.minLat },
            { lon: box.maxLon, lat: box.maxLat },
            { lon: box.minLon, lat: box.maxLat },
        ],
    ],
});
const count = (positions: Float32Array): number => positions.length / 9 / TRIANGLES_PER_BOULDER;

describe('buildBoulders (FR-FEAT-012)', () => {
    it('scatters boulders in rock areas, denser in scree', () => {
        const rock = count(buildBoulders([area('rock')], model, style).positions);
        const scree = count(buildBoulders([area('scree')], model, style).positions);

        expect(rock).toBeGreaterThan(0);
        expect(Number.isInteger(rock)).toBe(true);
        expect(scree).toBeGreaterThan(rock);
    });

    it('is deterministic', () => {
        expect(buildBoulders([area('rock')], model, style)).toEqual(buildBoulders([area('rock')], model, style));
    });

    it('ignores other land cover', () => {
        expect(buildBoulders([area('forest')], model, style).positions).toHaveLength(0);
    });

    it('keeps boulders within their area', () => {
        const positions = buildBoulders([area('rock')], model, style).positions;
        const southWest = projection.toLocal({ lon: square.minLon, lat: square.minLat }, 0);
        const northEast = projection.toLocal({ lon: square.maxLon, lat: square.maxLat }, 0);
        const margin = style.rockSize * (1 + style.sizeVariation);
        for (let i = 0; i < positions.length; i += 3) {
            expect(positions[i]!).toBeGreaterThan(southWest.x - margin);
            expect(positions[i]!).toBeLessThan(northEast.x + margin);
            expect(positions[i + 2]!).toBeGreaterThan(northEast.z - margin);
            expect(positions[i + 2]!).toBeLessThan(southWest.z + margin);
        }
    });

    it('limits the number of boulders', () => {
        expect(count(buildBoulders([area('scree')], model, { ...style, maxBoulders: 7 }).positions)).toBe(7);
        expect(buildBoulders([area('scree')], model, { ...style, maxBoulders: 0 }).positions).toHaveLength(0);
    });

    it('leaves out areas outside the terrain', () => {
        const outside = { minLon: 10.1, minLat: 47.3, maxLon: 10.102, maxLat: 47.3015 };
        expect(buildBoulders([area('rock', outside)], model, style).positions).toHaveLength(0);
    });
});

describe('insideRings', () => {
    const outer = [
        { x: 0, z: 0 },
        { x: 10, z: 0 },
        { x: 10, z: 10 },
        { x: 0, z: 10 },
    ];
    const hole = [
        { x: 4, z: 4 },
        { x: 6, z: 4 },
        { x: 6, z: 6 },
        { x: 4, z: 6 },
    ];

    it('uses the even-odd rule', () => {
        expect(insideRings({ x: 2, z: 2 }, [outer, hole])).toBe(true);
        expect(insideRings({ x: 5, z: 5 }, [outer, hole])).toBe(false);
        expect(insideRings({ x: 12, z: 5 }, [outer, hole])).toBe(false);
    });
});
