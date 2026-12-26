import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { pointInRing } from '@/domain/geometry/polygon-2d';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { buildBoulders, insideEdges, rowBands } from '@/domain/map-features/boulders';
import type { ElevationGrid } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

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

    it('still finds as many boulders as allowed when most of the area lies outside the terrain', () => {
        const wide = area('scree', { minLon: 9.926, minLat: 47.3, maxLon: 9.98, maxLat: 47.3015 });
        const all = count(buildBoulders([wide], model, { ...style, maxBoulders: 1e6 }).positions);
        expect(all).toBeGreaterThan(20);

        expect(count(buildBoulders([wide], model, { ...style, maxBoulders: all - 5 }).positions)).toBe(all - 5);
        expect(count(buildBoulders([wide], model, { ...style, maxBoulders: all + 5 }).positions)).toBe(all);
    });

    it('leaves steep rock faces free, independent of the vertical exaggeration', () => {
        // rising eastwards by `degrees`
        const rampOf = (degrees: number, exaggeration = 1): TerrainModel => {
            const cellM = (model.bounds.max.x - model.bounds.min.x) / (size - 1);
            const rise = cellM * Math.tan((degrees * Math.PI) / 180);
            const values = Float32Array.from({ length: size * size }, (_, i) => 1000 + (i % size) * rise);
            return buildTerrainModel({ ...grid, values, maxElevation: 1000 + (size - 1) * rise }, new HypsometricPalette(), exaggeration);
        };

        expect(count(buildBoulders([area('rock')], rampOf(30, 2), style).positions)).toBeGreaterThan(0);
        expect(count(buildBoulders([area('rock')], rampOf(45), style).positions)).toBe(0);
    });

    it('leaves out areas outside the terrain', () => {
        const outside = { minLon: 10.1, minLat: 47.3, maxLon: 10.102, maxLat: 47.3015 };
        expect(buildBoulders([area('rock', outside)], model, style).positions).toHaveLength(0);
    });
});

describe('rowBands / insideEdges', () => {
    // concave, with a hole and a vertex exactly on a row border
    const star = [
        { x: 0, z: 0 },
        { x: 30, z: 5 },
        { x: 12, z: 12 },
        { x: 30, z: 27 },
        { x: 2, z: 30 },
        { x: 9, z: 18 },
    ];
    const hole = [
        { x: 5, z: 5 },
        { x: 9, z: 6 },
        { x: 7, z: 9 },
    ];

    it('decide by the even-odd rule over all rings for every point of every row', () => {
        const spacing = 3;
        const bands = rowBands([star, hole], -1, 11, spacing);
        for (let z = -2; z < 33; z += 0.37) {
            for (let x = -2; x < 33; x += 0.41) {
                const band = bands[Math.floor(z / spacing) + 1]!;
                expect(insideEdges({ x, z }, band.edges), `${x}, ${z}`).toBe(pointInRing({ x, z }, star) !== pointInRing({ x, z }, hole));
            }
        }
    });
});

describe('placing boulders', () => {
    it('does not place twice where areas of the same kind overlap', () => {
        const once = count(buildBoulders([area('scree')], model, style).positions);
        const twice = count(buildBoulders([area('scree'), { ...area('scree'), id: 'way/other' }], model, style).positions);

        expect(twice).toBe(once);
    });
});
