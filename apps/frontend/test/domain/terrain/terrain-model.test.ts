import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainMesh } from '@/domain/terrain/terrain-mesh';
import {
    type TerrainModel,
    buildTerrainModel,
    cellSplitsNorthWestToSouthEast,
    simplifyTerrainModel,
    terrainHeightAt,
} from '@/domain/terrain/terrain-model';
import { initialViewFor, terrainDiagonal } from '@/domain/view/view-state';
import { rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };

describe('LocalProjection', () => {
    const projection = new LocalProjection({ lon: 9.885, lat: 47.3075 });

    it('maps the origin to (0, elevation, 0)', () => {
        expect(projection.toLocal({ lon: 9.885, lat: 47.3075 }, 1500)).toEqual({ x: 0, y: 1500, z: -0 });
    });

    it('uses x = east and z = south', () => {
        const north = projection.toLocal({ lon: 9.885, lat: 47.3175 }, 0);
        const east = projection.toLocal({ lon: 9.895, lat: 47.3075 }, 0);

        expect(north.z).toBeCloseTo(-1112, 0);
        expect(east.x).toBeCloseTo(754, 0);
    });
});

describe('HypsometricPalette', () => {
    const palette = new HypsometricPalette([
        { elevation: 0, color: [0, 0, 0] },
        { elevation: 100, color: [1, 1, 1] },
    ]);

    it('clamps outside the stops and interpolates between them', () => {
        expect(palette.colorAt(-50)).toEqual([0, 0, 0]);
        expect(palette.colorAt(500)).toEqual([1, 1, 1]);
        expect(palette.colorAt(25)).toEqual([0.25, 0.25, 0.25]);
    });
});

describe('buildTerrainModel', () => {
    const model = buildTerrainModel(rampGrid(bbox, 3, 2), new HypsometricPalette(), 2);

    it('creates one vertex per sample and two triangles per cell', () => {
        expect(model.positions).toHaveLength(3 * 2 * 3);
        expect(model.colors).toHaveLength(3 * 2 * 3);
        expect(model.uvs).toHaveLength(3 * 2 * 2);
        expect(model.indices).toHaveLength(2 * 1 * 6);
    });

    it('applies vertical exaggeration and orients rows north to south', () => {
        expect(model.positions[1]).toBe(2000);
        expect(model.positions[2]).toBeLessThan(0);
        expect(model.positions[3 * 3 + 2]).toBeGreaterThan(0);
        expect(model.bounds.max.y).toBe(3000);
    });

    it('maps the uvs to the cell centres with v = 1 at the northern edge', () => {
        const [u0, v0] = Array.from(model.uvs.slice(0, 2));
        const [u1, v1] = Array.from(model.uvs.slice(-2));
        expect(u0).toBeCloseTo(1 / 6);
        expect(v0).toBeCloseTo(3 / 4);
        expect(u1).toBeCloseTo(5 / 6);
        expect(v1).toBeCloseTo(1 / 4);
    });

    it('places the origin of the local frame at the bbox centre', () => {
        expect(model.origin.lon).toBeCloseTo(9.885);
        expect(model.origin.lat).toBeCloseTo(47.3075);
    });
});

describe('terrainHeightAt', () => {
    // 3 × 2 ramp: north row 1000/1100/1200, south row 1300/1400/1500
    const model = buildTerrainModel(rampGrid(bbox, 3, 2), new HypsometricPalette());
    const { min, max } = model.bounds;
    const midX = (min.x + max.x) / 2;
    const midZ = (min.z + max.z) / 2;

    it('returns vertex heights at grid corners', () => {
        expect(terrainHeightAt(model, min.x, min.z)).toBeCloseTo(1000);
        expect(terrainHeightAt(model, max.x, max.z)).toBeCloseTo(1500);
        expect(terrainHeightAt(model, midX, min.z)).toBeCloseTo(1100);
    });

    it('interpolates bilinearly between vertices', () => {
        expect(terrainHeightAt(model, midX, midZ)).toBeCloseTo(1250);
        expect(terrainHeightAt(model, (min.x + midX) / 2, midZ)).toBeCloseTo(1200);
    });

    it('clamps positions outside the grid to its edge', () => {
        expect(terrainHeightAt(model, min.x - 5000, min.z - 5000)).toBeCloseTo(1000);
        expect(terrainHeightAt(model, max.x + 5000, max.z + 5000)).toBeCloseTo(1500);
    });

    it('follows the mesh triangles split along the north-east to south-west diagonal', () => {
        // single cell: nw 0, ne 0, sw 0, se 100
        const values = Float32Array.from([0, 0, 0, 100]);
        const cell = buildTerrainModel({ bbox, width: 2, height: 2, values, minElevation: 0, maxElevation: 100 }, new HypsometricPalette());
        const at = (tx: number, tz: number): number =>
            terrainHeightAt(
                cell,
                cell.bounds.min.x + tx * (cell.bounds.max.x - cell.bounds.min.x),
                cell.bounds.min.z + tz * (cell.bounds.max.z - cell.bounds.min.z)
            );

        expect(at(0.5, 0.5)).toBeCloseTo(0);
        expect(at(0.25, 0.25)).toBeCloseTo(0);
        expect(at(0.75, 0.75)).toBeCloseTo(50);
    });
});

describe('cell diagonals', () => {
    /** 4 × 4 grid, 100 m on the cells where `ridge(col, row)` holds, else 0 m. */
    const model4 = (ridge: (col: number, row: number) => boolean): TerrainModel =>
        buildTerrainModel(
            {
                bbox,
                width: 4,
                height: 4,
                values: Float32Array.from({ length: 16 }, (_, i) => (ridge(i % 4, Math.floor(i / 4)) ? 100 : 0)),
                minElevation: 0,
                maxElevation: 100,
            },
            new HypsometricPalette()
        );

    it('splits cells along a ridge running north-west to south-east', () => {
        expect(
            cellSplitsNorthWestToSouthEast(
                model4((col, row) => col === row),
                1,
                1
            )
        ).toBe(true);
    });

    it('splits cells along a ridge running north-east to south-west', () => {
        expect(
            cellSplitsNorthWestToSouthEast(
                model4((col, row) => col + row === 3),
                1,
                1
            )
        ).toBe(false);
    });

    it('splits cells along a gully too', () => {
        expect(
            cellSplitsNorthWestToSouthEast(
                model4((col, row) => col !== row),
                1,
                1
            )
        ).toBe(true);
    });

    it('interpolates heights within the triangles of a NW–SE split cell', () => {
        const ridge = model4((col, row) => col === row);
        const { min, max } = ridge.bounds;
        const at = (col: number, row: number): number =>
            terrainHeightAt(ridge, min.x + (col / 3) * (max.x - min.x), min.z + (row / 3) * (max.z - min.z));

        // centre of cell (1, 1) lies on its NW–SE diagonal between two ridge vertices (100 m)
        expect(at(1.5, 1.5)).toBeCloseTo(100);
        // north-east triangle nw 100, ne 0, se 100: linear within it
        expect(at(1.75, 1.25)).toBeCloseTo(50);
    });
});

describe('initialViewFor', () => {
    const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
    const view = initialViewFor(model);
    const dx = view.cameraPosition.x - view.target.x;
    const dy = view.cameraPosition.y - view.target.y;
    const dz = view.cameraPosition.z - view.target.z;

    it('targets the terrain centre', () => {
        const { min, max } = model.bounds;
        expect(view.target).toEqual({ x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 });
    });

    it('looks from the south-east at about 35° elevation', () => {
        expect(dx).toBeGreaterThan(0);
        expect(dz).toBeCloseTo(dx);
        expect((Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI).toBeCloseTo(35);
    });

    it('keeps a distance proportional to the region size', () => {
        expect(Math.hypot(dx, dy, dz)).toBeCloseTo(terrainDiagonal(model) * 0.9);
    });
});

describe('simplifyTerrainModel (ADR-0023)', () => {
    const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
    const width = 17;
    const height = 13;
    const values = Float32Array.from({ length: width * height }, (_, i) => {
        const col = i % width;
        const row = Math.floor(i / width);
        return 1000 + 300 * Math.exp(-((col - 8) ** 2 + (row - 6) ** 2) / 20);
    });
    const grid = { bbox, width, height, values, minElevation: 1000, maxElevation: 1300 };
    const full = buildTerrainModel(grid, new HypsometricPalette());
    const mesh = buildTerrainMesh(values, width, height, 5);
    const model = simplifyTerrainModel(full, mesh);

    it('renders the mesh triangles over the grid vertices', () => {
        expect(model.surface).toBe('simplified');
        expect(model.indices.length).toBe(mesh.indices.length);
        expect(model.indices.length).toBeLessThan(full.indices.length);
        expect(Array.from(model.indices).every((v) => mesh.samples.includes(v))).toBe(true);
        expect(model.positions).toBe(full.positions);
    });

    it('answers heights on the mesh: exact at its vertices, linear in its triangles', () => {
        for (const sample of mesh.samples) {
            const [x, y, z] = [0, 1, 2].map((k) => full.positions[sample * 3 + k]!);
            expect(terrainHeightAt(model, x!, z!)).toBeCloseTo(y!, 3);
        }
        const [a, b, c] = [0, 1, 2].map((k) => model.indices[k]!);
        const at = (v: number, k: number): number => full.positions[v * 3 + k]!;
        const centre = (k: number): number => (at(a!, k) + at(b!, k) + at(c!, k)) / 3;
        expect(terrainHeightAt(model, centre(0), centre(2))).toBeCloseTo(centre(1), 3);
    });

    it('stays within the error of the grid', () => {
        for (let i = 0; i < width * height; i++) {
            const [x, y, z] = [0, 1, 2].map((k) => full.positions[i * 3 + k]!);
            expect(Math.abs(terrainHeightAt(model, x!, z!) - y!)).toBeLessThanOrEqual(5 + 1e-3);
        }
    });

    it('closes the base along the mesh boundary', () => {
        const boundary = Array.from(mesh.samples).filter((s) => {
            const col = s % width;
            const row = Math.floor(s / width);
            return col === 0 || row === 0 || col === width - 1 || row === height - 1;
        });
        // corners lie on two walls; two wall vertices (top and bottom) per edge vertex, plus the 4 bottom corners
        expect(model.base.positions.length / 3).toBe((boundary.length + 4) * 2 + 4);
    });
});
