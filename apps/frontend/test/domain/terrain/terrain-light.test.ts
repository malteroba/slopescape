import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import {
    SUN_DIRECTION,
    buildTerrainLight,
    buildTerrainLightStrip,
    facetLight,
    joinTerrainLight,
    terrainLightAt,
    vertexLight,
} from '@/domain/terrain/terrain-light';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const SIZE = 41;

function model(elevation: (col: number, row: number) => number): TerrainModel {
    const values = Float32Array.from({ length: SIZE * SIZE }, (_, i) => elevation(i % SIZE, Math.floor(i / SIZE)));
    const grid: ElevationGrid = {
        bbox,
        width: SIZE,
        height: SIZE,
        values,
        minElevation: Math.min(...values),
        maxElevation: Math.max(...values),
    };
    return buildTerrainModel(grid, new HypsometricPalette());
}

/** x and z of a grid sample. */
function at(terrain: TerrainModel, col: number, row: number): [number, number] {
    const { min, max } = terrain.bounds;
    return [min.x + ((max.x - min.x) * col) / (SIZE - 1), min.z + ((max.z - min.z) * row) / (SIZE - 1)];
}

describe('buildTerrainLight', () => {
    // a high wall running north–south through the middle of a plain; the sun shines from the north-west
    const wall = model((col) => (col === 20 ? 3000 : 1000));
    const light = buildTerrainLight(wall, { maxSize: SIZE });

    it('covers the terrain with the grid size, two bytes per cell', () => {
        expect(light.width).toBe(SIZE);
        expect(light.height).toBe(SIZE);
        expect(light.values).toHaveLength(SIZE * SIZE * 2);
    });

    it('lies in the shadow behind a wall and in the sun before it (FR-TERRAIN-011)', () => {
        const [sunEast] = terrainLightAt(light, wall, ...at(wall, 22, 20));
        const [sunWest] = terrainLightAt(light, wall, ...at(wall, 15, 20));

        expect(sunEast).toBe(0);
        expect(sunWest).toBe(1);
    });

    it('shades slopes that face away from the sun and are steeper than its 30° elevation', () => {
        const elevationDegrees = (Math.asin(SUN_DIRECTION[1] / Math.hypot(...SUN_DIRECTION)) * 180) / Math.PI;
        expect(elevationDegrees).toBeCloseTo(30);

        const spacing = at(wall, 1, 0)[0] - at(wall, 0, 0)[0];
        // falls to the south-east, away from the sun, by the given angle
        const sunAtCentre = (degrees: number): number => {
            const drop = (spacing * Math.tan((degrees * Math.PI) / 180)) / Math.SQRT2;
            const slope = model((col, row) => 30000 - drop * (col + row));
            return terrainLightAt(buildTerrainLight(slope, { maxSize: SIZE }), slope, ...at(slope, 20, 20))[0];
        };
        expect(sunAtCentre(40)).toBe(0);
        expect(sunAtCentre(20)).toBe(1);
    });

    it('sees less sky next to the wall than far from it', () => {
        const [, skyNear] = terrainLightAt(light, wall, ...at(wall, 21, 20));
        const [, skyFar] = terrainLightAt(light, wall, ...at(wall, 2, 20));

        expect(skyNear).toBeLessThan(0.9);
        expect(skyFar).toBeGreaterThan(skyNear);
    });

    it('is fully lit on a plain', () => {
        const plain = model(() => 1000);
        const values = buildTerrainLight(plain).values;

        expect(values.every((v) => v === 255)).toBe(true);
    });

    it('takes the elevation grid up to 512 cells by default', () => {
        expect(buildTerrainLight(wall).width).toBe(SIZE);
    });

    it('still finds the shadow on a coarser grid', () => {
        const half = buildTerrainLight(wall, { maxSize: 21 });

        expect(terrainLightAt(half, wall, ...at(wall, 23, 20))[0]).toBe(0);
    });

    it('samples the elevation grid more coarsely above maxSize', () => {
        const coarse = buildTerrainLight(wall, { maxSize: 16 });

        expect(coarse.width).toBe(16);
        expect(coarse.values).toHaveLength(16 * 16 * 2);
    });

    it.each([1, 3, SIZE + 5])('gives the same light when baked in %i strips (ADR-0045)', (count) => {
        const strips = Array.from({ length: count }, (_, index) => buildTerrainLightStrip(wall, { index, count }, { maxSize: SIZE }));

        expect(joinTerrainLight(strips)).toEqual(light);
    });

    it('is deterministic', () => {
        expect(buildTerrainLight(wall, { maxSize: SIZE }).values).toEqual(light.values);
    });
});

describe('facetLight and vertexLight', () => {
    const wall = model((col) => (col === 20 ? 3000 : 1000));
    const light = buildTerrainLight(wall, { maxSize: SIZE });

    it('gives two values per triangle, taken at its centre', () => {
        const facets = facetLight(light, wall);

        expect(facets).toHaveLength((wall.indices.length / 3) * 2);
        const [a, b, c] = [...wall.indices.subarray(0, 3)].map((v) => [wall.positions[3 * v]!, wall.positions[3 * v + 2]!]);
        const centre = terrainLightAt(light, wall, (a![0]! + b![0]! + c![0]!) / 3, (a![1]! + b![1]! + c![1]!) / 3);
        expect(facets[0]).toBe(Math.round(centre[0]));
        expect(facets[1]).toBeCloseTo(centre[1], 5);
    });

    it('puts each facet either in the sun or in the shadow (hard shadows)', () => {
        const sun = facetLight(light, wall).filter((_, i) => i % 2 === 0);

        expect(new Set(sun)).toEqual(new Set([0, 1]));
    });

    it('gives two values per grid vertex', () => {
        const vertices = vertexLight(light, wall);

        expect(vertices).toHaveLength((wall.positions.length / 3) * 2);
        expect(vertices[2 * (20 * SIZE + 22)]).toBe(0);
    });
});
