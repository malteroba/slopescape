import { describe, expect, it } from 'vitest';
import type { ElevationGrid, GeoPoint } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { LocalProjection } from '@/domain/local-projection';
import { type PisteSurface, buildPistes, groupRings } from '@/domain/piste-surfaces';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import type { SkiRun } from '@/domain/ski-feature';
import { buildTerrainMesh } from '@/domain/terrain-mesh';
import { buildTerrainModel, cellSplitsNorthWestToSouthEast, simplifyTerrainModel, terrainHeightAt } from '@/domain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const size = 9;
/** Bumpy terrain, so that a surface only matches it when it is cut along the mesh. */
const grid: ElevationGrid = {
    bbox,
    width: size,
    height: size,
    values: Float32Array.from({ length: size * size }, (_, i) => 1000 + ((i * i * 37) % 11) * 40),
    minElevation: 1000,
    maxElevation: 1400,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const projection = new LocalProjection(model.origin);

const square = (minLon: number, minLat: number, maxLon: number, maxLat: number): GeoPoint[] => [
    { lon: minLon, lat: minLat },
    { lon: maxLon, lat: minLat },
    { lon: maxLon, lat: maxLat },
    { lon: minLon, lat: maxLat },
    { lon: minLon, lat: minLat },
];

const area = (lines: GeoPoint[][]): SkiRun => ({ kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: true, lines });
const lineRun = (line: GeoPoint[]): SkiRun => ({
    kind: 'run',
    uses: ['downhill'],
    difficulty: 'intermediate',
    isArea: false,
    lines: [line],
});

/** Area of a ring in the local x/z plane. */
function localArea(ring: GeoPoint[]): number {
    const points = ring.map((p) => projection.toLocal(p, 0));
    let sum = 0;
    for (let i = 1; i < points.length; i++) sum += points[i - 1]!.x * points[i]!.z - points[i]!.x * points[i - 1]!.z;
    return Math.abs(sum) / 2;
}

/** Sum of the triangle areas projected onto the x/z plane. */
function projectedArea({ positions, indices }: PisteSurface): number {
    const x = (k: number): number => positions[indices[k]! * 3]!;
    const z = (k: number): number => positions[indices[k]! * 3 + 2]!;
    let sum = 0;
    for (let k = 0; k < indices.length; k += 3) {
        sum += Math.abs((x(k + 1) - x(k)) * (z(k + 2) - z(k)) - (z(k + 1) - z(k)) * (x(k + 2) - x(k))) / 2;
    }
    return sum;
}

describe('groupRings', () => {
    const ring = (min: number, max: number): { x: number; z: number }[] => [
        { x: min, z: min },
        { x: max, z: min },
        { x: max, z: max },
        { x: min, z: max },
    ];

    it('turns rings inside another ring into holes of the smallest enclosing outer ring', () => {
        const polygons = groupRings([ring(0, 100), ring(10, 90), ring(20, 80), ring(30, 40), ring(200, 210)]);

        expect(polygons).toHaveLength(3);
        expect(polygons[0]!.holes).toEqual([ring(10, 90)]);
        expect(polygons[1]!.outer).toEqual(ring(20, 80));
        expect(polygons[1]!.holes).toEqual([ring(30, 40)]);
        expect(polygons[2]!.holes).toEqual([]);
    });
});

describe('buildPistes', () => {
    const outer = square(9.86, 47.28, 9.9, 47.32);
    const hole = square(9.87, 47.29, 9.88, 47.3);

    it('fills areas with their real shape, lying exactly on the terrain', () => {
        const style = DEFAULT_RENDERING_STYLE.pistes;
        const { surfaces } = buildPistes([area([outer, hole])], model, {
            ...style,
            offset: 1,
            colors: { ...style.colors, difficulty: { easy: 0x1f6fd1 } },
        });
        const [areas, bands] = surfaces;
        const splits = Array.from({ length: (size - 1) ** 2 }, (_, i) =>
            cellSplitsNorthWestToSouthEast(model, i % (size - 1), Math.floor(i / (size - 1)))
        );
        expect(new Set(splits)).toEqual(new Set([true, false]));

        expect(projectedArea(areas!)).toBeCloseTo(localArea(outer) - localArea(hole), -2);
        for (let i = 0; i < areas!.positions.length; i += 3) {
            const [x, y, z] = [areas!.positions[i]!, areas!.positions[i + 1]!, areas!.positions[i + 2]!];
            expect(y).toBeCloseTo(terrainHeightAt(model, x, z) + 1, 2);
        }
        expect(areas!.colors.slice(0, 3)).toEqual(Float32Array.from([0x1f / 255, 0x6f / 255, 0xd1 / 255]));
        expect(bands!.positions).toHaveLength(0);
    });

    it('cuts areas along the triangles of a low-poly mesh (ADR-0023)', () => {
        const lowPoly = simplifyTerrainModel(model, buildTerrainMesh(grid.values, size, size, 30));
        expect(lowPoly.indices.length).toBeLessThan(model.indices.length);

        const [areas] = buildPistes([area([outer, hole])], lowPoly, { ...DEFAULT_RENDERING_STYLE.pistes, offset: 1 }).surfaces;

        expect(projectedArea(areas!)).toBeCloseTo(localArea(outer) - localArea(hole), -2);
        // the centre of every piece lies on the surface too, so no piece spans a fold of the mesh
        const { positions, indices } = areas!;
        for (let t = 0; t < indices.length; t += 3) {
            const centre = [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, k) => sum + positions[indices[t + k]! * 3 + axis]!, 0) / 3);
            expect(centre[1]).toBeCloseTo(terrainHeightAt(lowPoly, centre[0]!, centre[2]!) + 1, 2);
        }
    });

    it('stores every point once for all pieces around it', () => {
        const [areas] = buildPistes([area([outer, hole])], model).surfaces;
        const keys = new Set<string>();
        for (let i = 0; i < areas!.positions.length; i += 3) keys.add(`${areas!.positions[i]},${areas!.positions[i + 2]}`);

        expect(keys.size).toBe(areas!.positions.length / 3);
        expect(areas!.positions.length / 3).toBeLessThan(0.5 * areas!.indices.length);
    });

    it('cuts areas off at the edge of the terrain', () => {
        const { surfaces } = buildPistes([area([square(9.9, 47.3, 10.1, 47.4)])], model);
        const xs = surfaces[0]!.positions.filter((_, i) => i % 3 === 0);

        expect(xs.length).toBeGreaterThan(0);
        expect(Math.max(...xs)).toBeLessThanOrEqual(model.bounds.max.x + 1e-3);
    });

    it('outlines areas', () => {
        const { outlines, centerLines } = buildPistes([area([outer])], model);

        expect(outlines.positions.length).toBeGreaterThan(0);
        expect(centerLines.positions).toHaveLength(0);
    });

    it('draws only the centre line of a line run lying inside an area', () => {
        const inside = lineRun([
            { lon: 9.885, lat: 47.285 },
            { lon: 9.895, lat: 47.315 },
        ]);
        const { surfaces, centerLines } = buildPistes([area([outer]), inside], model);

        expect(surfaces[1]!.positions).toHaveLength(0);
        expect(centerLines.positions.length).toBeGreaterThan(0);
    });

    it('styles outlines and centre lines separately', () => {
        const line = lineRun([
            { lon: 9.84, lat: 47.33 },
            { lon: 9.93, lat: 47.33 },
        ]);
        const { outlines, centerLines } = buildPistes([area([outer]), line], model, {
            ...DEFAULT_RENDERING_STYLE.pistes,
            outlineOpacity: 0.3,
            outlineWidth: 1,
            centerLineOpacity: 0.8,
            centerLineWidth: 3,
        });

        expect([outlines.opacity, outlines.width]).toEqual([0.3, 1]);
        expect([centerLines.opacity, centerLines.width]).toEqual([0.8, 3]);
    });

    it('draws a band of the estimated width around other line runs', () => {
        const westToEast = lineRun([
            { lon: 9.84, lat: 47.33 },
            { lon: 9.93, lat: 47.33 },
        ]);
        const { surfaces } = buildPistes([westToEast], model, { ...DEFAULT_RENDERING_STYLE.pistes, estimatedWidth: 20, bandOpacity: 0.2 });
        const band = surfaces[1]!;
        const xs = band.positions.filter((_, i) => i % 3 === 0);
        const length = Math.max(...xs) - Math.min(...xs);
        const zs = band.positions.filter((_, i) => i % 3 === 2);

        expect(band.opacity).toBe(0.2);
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(20, 3);
        expect(projectedArea(band)).toBeCloseTo(length * 20, -2);
    });

    it('ignores runs outside the terrain', () => {
        const outside = lineRun([
            { lon: 11, lat: 48 },
            { lon: 11.1, lat: 48.1 },
        ]);
        const { surfaces, outlines, centerLines } = buildPistes([outside, area([square(11, 48, 11.1, 48.1)])], model);

        expect(surfaces.every((surface) => surface.positions.length === 0)).toBe(true);
        expect(outlines.positions).toHaveLength(0);
        expect(centerLines.positions).toHaveLength(0);
    });
});
