import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Cliff } from '@/domain/map-data/cliff';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { bandPolygons, buildCliffFaces } from '@/domain/map-features/cliff-faces';
import type { ElevationGrid } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const size = 9;
const flat: ElevationGrid = {
    bbox,
    width: size,
    height: size,
    values: new Float32Array(size * size).fill(1500),
    minElevation: 1500,
    maxElevation: 1500,
};
// rises to the east by 50 m per column (about 940 m)
const sloped: ElevationGrid = {
    ...flat,
    values: Float32Array.from({ length: size * size }, (_, i) => 1000 + (i % size) * 50),
    minElevation: 1000,
    maxElevation: 1400,
};
const style = DEFAULT_RENDERING_STYLE.cliffs;

const cliff = (line: Cliff['line']): Cliff => ({ id: 'way/1', line });
const eastward = cliff([
    { lon: 9.885, lat: 47.3 },
    { lon: 9.887, lat: 47.3 },
]);

type Vec = [number, number, number];

/** The points of every triangle, indexed or not. */
function triangles(mesh: SolidMesh): Vec[][] {
    const point = (index: number): Vec => Array.from(mesh.positions.slice(index * 3, index * 3 + 3)) as Vec;
    const indices = mesh.indices ?? Uint32Array.from({ length: mesh.positions.length / 3 }, (_, k) => k);
    const result: Vec[][] = [];
    for (let k = 0; k < indices.length; k += 3) result.push([point(indices[k]!), point(indices[k + 1]!), point(indices[k + 2]!)]);
    return result;
}

function coordinates(positions: Float32Array, axis: 0 | 1 | 2): number[] {
    return Array.from({ length: positions.length / 3 }, (_, i) => positions[i * 3 + axis]!);
}

/** Edges not shared by a triangle in the opposite direction, apart from the wall bottoms below the ground. */
function openEdges(mesh: SolidMesh, model: TerrainModel): string[] {
    const key = (v: Vec): string => v.join(',');
    const all = triangles(mesh);
    const edges = new Set<string>();
    for (const t of all) t.forEach((v, k) => edges.add(`${key(v)}|${key(t[(k + 1) % 3]!)}`));
    const bottom = (v: Vec): boolean => v[1] < terrainHeightAt(model, v[0], v[2]);
    const open: string[] = [];
    for (const t of all) {
        t.forEach((a, k) => {
            const b = t[(k + 1) % 3]!;
            if (!(bottom(a) && bottom(b)) && !edges.has(`${key(b)}|${key(a)}`)) open.push(`${key(a)}|${key(b)}`);
        });
    }
    return open;
}

describe('buildCliffFaces (FR-FEAT-012)', () => {
    it('drapes the band mostly onto the lower side, to the right of the line direction', () => {
        const model = buildTerrainModel(flat, new HypsometricPalette());
        const line = new LocalProjection(model.origin).toLocal({ lon: 9.885, lat: 47.3 }, 0);
        const zs = coordinates(buildCliffFaces([eastward], model, style).positions, 2).map((z) => z - line.z);

        // eastward: right is south (+z)
        expect(Math.max(...zs)).toBeGreaterThan(style.width * 0.8);
        expect(Math.max(...zs)).toBeGreaterThan(2 * -Math.min(...zs));
    });

    it('lies flat about the band height above the ground', () => {
        const model = buildTerrainModel(flat, new HypsometricPalette());
        const ys = coordinates(buildCliffFaces([eastward], model, { ...style, heightVariation: 0 }).positions, 1);

        expect(Math.max(...ys)).toBeCloseTo(1500 + style.height, 3);
        expect(Math.min(...ys)).toBeLessThan(1500);
    });

    it('leaves a river and a water area free', () => {
        const model = buildTerrainModel(flat, new HypsometricPalette());
        const { x, z } = new LocalProjection(model.origin).toLocal({ lon: 9.886, lat: 47.3 }, 0);
        const inWater = (water: LandCoverFeature[], halfWidth: number): number => {
            const { positions } = buildCliffFaces([eastward], model, style, water, 12);
            const zs = coordinates(positions, 2);
            return coordinates(positions, 0).filter((px, i) => Math.abs(px - x) < halfWidth && Math.abs(zs[i]! - z) < 30).length;
        };
        // across the middle of the cliff
        const river: LandCoverFeature = {
            id: 'way/2',
            type: 'line',
            kind: 'river',
            line: [
                { lon: 9.886, lat: 47.299 },
                { lon: 9.886, lat: 47.301 },
            ],
        };
        const pond: LandCoverFeature = {
            id: 'way/3',
            type: 'area',
            kind: 'water',
            rings: [
                [
                    { lon: 9.8858, lat: 47.299 },
                    { lon: 9.8862, lat: 47.299 },
                    { lon: 9.8862, lat: 47.301 },
                    { lon: 9.8858, lat: 47.301 },
                ],
            ],
        };

        expect(inWater([], 5)).toBeGreaterThan(0);
        expect(inWater([river], 5)).toBe(0);
        expect(inWater([pond], 10)).toBe(0);
        expect(inWater([{ ...river, kind: 'stream' }], 5)).toBeGreaterThan(0);
    });

    it('leaves out cliffs outside the terrain', () => {
        const model = buildTerrainModel(flat, new HypsometricPalette());
        const outside = cliff([
            { lon: 10.1, lat: 47.3 },
            { lon: 10.101, lat: 47.3 },
        ]);
        expect(buildCliffFaces([outside], model, style).positions).toHaveLength(0);
    });

    it('stores every point once for all triangles around it', () => {
        const model = buildTerrainModel(sloped, new HypsometricPalette());
        const mesh = buildCliffFaces([eastward], model, style);

        expect(mesh.indices).toBeDefined();
        expect(mesh.positions.length / 3).toBeLessThan(0.35 * triangles(mesh).length * 3);
    });

    it('is closed along a straight cliff', () => {
        const model = buildTerrainModel(sloped, new HypsometricPalette());
        const mesh = buildCliffFaces([eastward], model, style);

        expect(mesh.positions.length).toBeGreaterThan(0);
        expect(openEdges(mesh, model)).toEqual([]);
    });

    it('has no gaps at tight and inward bends', () => {
        const model = buildTerrainModel(sloped, new HypsometricPalette());
        const hairpin = cliff([
            { lon: 9.885, lat: 47.3 },
            { lon: 9.886, lat: 47.3 },
            { lon: 9.8862, lat: 47.3001 },
            { lon: 9.885, lat: 47.30015 },
        ]);
        const inward = cliff([
            { lon: 9.885, lat: 47.3 },
            { lon: 9.886, lat: 47.3 },
            { lon: 9.886, lat: 47.301 },
        ]);

        for (const c of [hairpin, inward]) expect(openEdges(buildCliffFaces([c], model, style), model)).toEqual([]);
    });

    it('closes joints of cliffs that continue each other and rings', () => {
        const model = buildTerrainModel(sloped, new HypsometricPalette());
        const corner = { lon: 9.886, lat: 47.3 };
        const parts = [
            { id: 'way/2', line: [corner, { lon: 9.886, lat: 47.299 }] },
            { id: 'way/1', line: [{ lon: 9.885, lat: 47.3 }, corner] },
        ];
        const start = { lon: 9.885, lat: 47.3 };
        const ring = cliff([start, { lon: 9.885, lat: 47.3005 }, { lon: 9.886, lat: 47.3005 }, { lon: 9.886, lat: 47.3 }, start]);

        expect(openEdges(buildCliffFaces(parts, model, style), model)).toEqual([]);
        expect(openEdges(buildCliffFaces([ring], model, style), model)).toEqual([]);
    });
});

describe('bandPolygons', () => {
    it('spans a rectangle per segment, wider to the right of the line direction', () => {
        const [rectangle] = bandPolygons(
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
            ],
            4,
            1
        );

        expect(rectangle).toEqual([
            { x: 0, z: 4 },
            { x: 10, z: 4 },
            { x: 10, z: -1 },
            { x: 0, z: -1 },
        ]);
    });

    it('adds two wedges at every bend, and at the closing point of a ring', () => {
        const open = [
            { x: 0, z: 0 },
            { x: 10, z: 0 },
            { x: 10, z: 10 },
        ];
        const ring = [...open, { x: 0, z: 10 }, { x: 0, z: 0 }];

        expect(bandPolygons(open, 4, 1)).toHaveLength(2 + 2);
        expect(bandPolygons(ring, 4, 1)).toHaveLength(4 + 2 * 4);
    });
});
