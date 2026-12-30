import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import {
    buildTerrainLight,
    buildTerrainLightStrip,
    facetSky,
    joinTerrainLight,
    sunDirection,
    terrainLightAt,
    vertexSky,
} from '@/domain/terrain/terrain-light';
import { type TerrainModel, buildTerrainModel, simplifyTerrainModel } from '@/domain/terrain/terrain-model';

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

describe('sunDirection', () => {
    it.each([
        ['north', 0, 0, -1],
        ['east', 90, 1, 0],
        ['south', 180, 0, 1],
        ['west', 270, -1, 0],
    ])('points to the %s at %i°, as a unit vector', (_, azimuthDegrees, east, south) => {
        const [x, y, z] = sunDirection(azimuthDegrees);
        const level = Math.hypot(x, z);

        expect(x / level).toBeCloseTo(east);
        expect(z / level).toBeCloseTo(south);
        expect(Math.hypot(x, y, z)).toBeCloseTo(1);
    });
});

describe('buildTerrainLight', () => {
    // a high wall running west–east through the middle of a plain; the sun shines from the south
    const wall = model((_, row) => (row === 20 ? 3000 : 1000));
    const light = buildTerrainLight(wall, { maxSize: SIZE });

    it('covers the terrain with the grid size, two bytes per cell', () => {
        expect(light.width).toBe(SIZE);
        expect(light.height).toBe(SIZE);
        expect(light.values).toHaveLength(SIZE * SIZE * 2);
    });

    it('lies in the shadow behind a wall and in the sun before it (FR-TERRAIN-011)', () => {
        const [sunNorth] = terrainLightAt(light, wall, ...at(wall, 20, 18));
        const [sunSouth] = terrainLightAt(light, wall, ...at(wall, 20, 25));

        expect(sunNorth).toBe(0);
        expect(sunSouth).toBeGreaterThan(0.5);
    });

    it('casts the shadow to the other side with the sun in the north', () => {
        const north = buildTerrainLight(wall, { maxSize: SIZE, sunAzimuthDegrees: 0 });

        expect(terrainLightAt(north, wall, ...at(wall, 20, 18))[0]).toBeGreaterThan(0.5);
        expect(terrainLightAt(north, wall, ...at(wall, 20, 22))[0]).toBe(0);
    });

    it('shades slopes that face away from the sun and are steeper than its 30° elevation', () => {
        const elevationDegrees = (Math.asin(sunDirection(180)[1]) * 180) / Math.PI;
        expect(elevationDegrees).toBeCloseTo(30);

        const spacing = at(wall, 0, 1)[1] - at(wall, 0, 0)[1];
        // falls to the north, away from the sun, by the given angle
        const sunAtCentre = (degrees: number): number => {
            const drop = spacing * Math.tan((degrees * Math.PI) / 180);
            const slope = model((_, row) => 1000 + drop * row);
            return terrainLightAt(buildTerrainLight(slope, { maxSize: SIZE }), slope, ...at(slope, 20, 20))[0];
        };
        expect(sunAtCentre(40)).toBeLessThan(0.5);
        expect(sunAtCentre(20)).toBeGreaterThan(0.5);
    });

    it('sees less sky next to the wall than far from it', () => {
        const [, skyNear] = terrainLightAt(light, wall, ...at(wall, 20, 21));
        const [, skyFar] = terrainLightAt(light, wall, ...at(wall, 20, 2));

        expect(skyNear).toBeLessThan(0.9);
        expect(skyFar).toBeGreaterThan(skyNear);
    });

    it('is fully lit on a plain', () => {
        const plain = model(() => 1000);
        const values = buildTerrainLight(plain).values;

        expect(values.every((v, i) => (i % 2 === 0 ? v > 128 : v === 255))).toBe(true);
    });

    it('takes the elevation grid up to 512 cells by default', () => {
        expect(buildTerrainLight(wall).width).toBe(SIZE);
    });

    it('still finds the shadow on a coarser grid', () => {
        const half = buildTerrainLight(wall, { maxSize: 21 });

        expect(terrainLightAt(half, wall, ...at(wall, 20, 17))[0]).toBeLessThan(0.5);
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

describe('the edge of the shadow', () => {
    it('lies between the cells where the sun passes the top of the ridge', () => {
        // a wall of 200 m across a plain: its shadow is 200 m / tan 30° ≈ 346 m long, not a whole number of cells
        const wall = model((_, row) => (row === 30 ? 1200 : 1000));
        const light = buildTerrainLight(wall, { maxSize: SIZE });
        const [x, foot] = at(wall, 20, 30);
        const length = 200 / Math.tan(Math.PI / 6);

        expect(terrainLightAt(light, wall, x, foot - length + 30)[0]).toBeLessThan(0.5);
        expect(terrainLightAt(light, wall, x, foot - length - 30)[0]).toBeGreaterThan(0.5);
    });

    it('starts at the ridges of the rendered triangles, not at samples between them', () => {
        // the mesh leaves out a wall that the elevation grid has
        const wall = model((_, row) => (row === 20 ? 3000 : 1000));
        const flat = simplifyTerrainModel(wall, {
            samples: Uint32Array.of(0, SIZE - 1, SIZE * (SIZE - 1), SIZE * SIZE - 1),
            indices: Uint32Array.of(0, 2, 1, 1, 2, 3),
        });

        expect(buildTerrainLight(flat).values.every((v, i) => (i % 2 === 0 ? v > 128 : v === 255))).toBe(true);
    });
});

describe('facetSky and vertexSky', () => {
    const wall = model((_, row) => (row === 20 ? 3000 : 1000));
    const light = buildTerrainLight(wall, { maxSize: SIZE });

    it('gives one value per triangle, taken at its centre', () => {
        const facets = facetSky(light, wall);

        expect(facets).toHaveLength(wall.indices.length / 3);
        const [a, b, c] = [...wall.indices.subarray(0, 3)].map((v) => [wall.positions[3 * v]!, wall.positions[3 * v + 2]!]);
        const centre = terrainLightAt(light, wall, (a![0]! + b![0]! + c![0]!) / 3, (a![1]! + b![1]! + c![1]!) / 3);
        expect(facets[0]).toBeCloseTo(centre[1], 5);
    });

    it('gives one value per grid vertex, less next to the wall', () => {
        const vertices = vertexSky(light, wall);

        expect(vertices).toHaveLength(wall.positions.length / 3);
        expect(vertices[19 * SIZE + 20]).toBeLessThan(vertices[2 * SIZE + 20]!);
    });
});
