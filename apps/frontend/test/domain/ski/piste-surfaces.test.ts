import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { dashes } from '@/domain/geometry/polyline';
import type { SkiRun } from '@/domain/map-data/ski-feature';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { type PisteSurface, buildPistes, onWhite } from '@/domain/ski/piste-surfaces';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { groupRings } from '@/domain/terrain/draped-surface';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainMesh } from '@/domain/terrain/terrain-mesh';
import { buildTerrainModel, cellSplitsNorthWestToSouthEast, simplifyTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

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

/** rgb in 0–1 of a hex colour, as stored in the geometry (Float32). */
function channelsOf(color: number): number[] {
    return Array.from(Float32Array.from([(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff].map((c) => c / 255)));
}

describe('onWhite', () => {
    it('blends the colour with white by the opacity', () => {
        expect(onWhite(0x204080, 1)).toBe(0x204080);
        expect(onWhite(0x204080, 0)).toBe(0xffffff);
        expect(onWhite(0x000000, 0.5)).toBe(0x808080);
    });
});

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
        const style = DEFAULT_RENDERING_STYLE.runs;
        const { surfaces } = buildPistes([area([outer, hole])], model, {
            ...style,
            offset: 1,
            colors: { ...style.colors, difficulty: { ...style.colors.difficulty, blue: 0x1f6fd1 } },
        });
        const [bands, areas] = surfaces;
        const splits = Array.from({ length: (size - 1) ** 2 }, (_, i) =>
            cellSplitsNorthWestToSouthEast(model, i % (size - 1), Math.floor(i / (size - 1)))
        );
        expect(new Set(splits)).toEqual(new Set([true, false]));

        expect(projectedArea(areas!)).toBeCloseTo(localArea(outer) - localArea(hole), -2);
        for (let i = 0; i < areas!.positions.length; i += 3) {
            const [x, y, z] = [areas!.positions[i]!, areas!.positions[i + 1]!, areas!.positions[i + 2]!];
            expect(y).toBeCloseTo(terrainHeightAt(model, x, z) + 1, 2);
        }
        // the area opacity is applied against white, the area itself is opaque
        expect(areas!.opacity).toBe(1);
        expect(areas!.colors.slice(0, 3)).toEqual(Float32Array.from(channelsOf(onWhite(0x1f6fd1, style.areaOpacity))));
        expect(bands!.positions).toHaveLength(0);
    });

    it('cuts areas along the triangles of a low-poly mesh (ADR-0023)', () => {
        const lowPoly = simplifyTerrainModel(model, buildTerrainMesh(grid.values, size, size, 30));
        expect(lowPoly.indices.length).toBeLessThan(model.indices.length);

        const [, areas] = buildPistes([area([outer, hole])], lowPoly, { ...DEFAULT_RENDERING_STYLE.runs, offset: 1 }).surfaces;

        expect(projectedArea(areas!)).toBeCloseTo(localArea(outer) - localArea(hole), -2);
        // the centre of every piece lies on the surface too, so no piece spans a fold of the mesh
        const { positions, indices } = areas!;
        for (let t = 0; t < indices.length; t += 3) {
            const centre = [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, k) => sum + positions[indices[t + k]! * 3 + axis]!, 0) / 3);
            expect(centre[1]).toBeCloseTo(terrainHeightAt(lowPoly, centre[0]!, centre[2]!) + 1, 2);
        }
    });

    it('stores every point once for all pieces around it', () => {
        const [, areas] = buildPistes([area([outer, hole])], model).surfaces;
        const keys = new Set<string>();
        for (let i = 0; i < areas!.positions.length; i += 3) keys.add(`${areas!.positions[i]},${areas!.positions[i + 2]}`);

        expect(keys.size).toBe(areas!.positions.length / 3);
        expect(areas!.positions.length / 3).toBeLessThan(0.5 * areas!.indices.length);
    });

    it('cuts areas off at the edge of the terrain', () => {
        const { surfaces } = buildPistes([area([square(9.9, 47.3, 10.1, 47.4)])], model);
        const xs = surfaces[1]!.positions.filter((_, i) => i % 3 === 0);

        expect(xs.length).toBeGreaterThan(0);
        expect(Math.max(...xs)).toBeLessThanOrEqual(model.bounds.max.x + 1e-3);
    });

    it('outlines areas', () => {
        const [band, areas] = buildPistes([area([outer])], model, { ...DEFAULT_RENDERING_STYLE.runs, outlineOpacity: 0.5 }).surfaces;

        expect(areas!.outline!.positions.length).toBeGreaterThan(0);
        expect(band!.outline!.positions).toHaveLength(0);
    });

    it('outlines bands along both edges and across both ends', () => {
        const westToEast = lineRun([
            { lon: 9.84, lat: 47.33 },
            { lon: 9.93, lat: 47.33 },
        ]);
        const { surfaces } = buildPistes([westToEast], model, {
            ...DEFAULT_RENDERING_STYLE.runs,
            estimatedWidth: 20,
            outlineOpacity: 0.5,
        });
        const band = surfaces[0]!;
        const outlines = band.outline!;
        const xs = (positions: Float32Array): number[] => Array.from(positions.filter((_, i) => i % 3 === 0));
        const zs = (positions: Float32Array): number[] => Array.from(positions.filter((_, i) => i % 3 === 2));

        // the border spans the band exactly
        expect([Math.min(...xs(outlines.positions)), Math.max(...xs(outlines.positions))]).toEqual([
            Math.min(...xs(band.positions)),
            Math.max(...xs(band.positions)),
        ]);
        expect(Math.max(...zs(outlines.positions)) - Math.min(...zs(outlines.positions))).toBeCloseTo(20, 3);
        const { red } = DEFAULT_RENDERING_STYLE.runs.colors.difficulty;
        expect(Array.from(outlines.colors.slice(0, 3))).toEqual(channelsOf(onWhite(red, 0.5)));
    });

    it('shows a line run lying inside an area by the area alone', () => {
        const inside = lineRun([
            { lon: 9.885, lat: 47.285 },
            { lon: 9.895, lat: 47.315 },
        ]);
        const { surfaces } = buildPistes([area([outer]), inside], model);

        expect(surfaces[0]!.positions).toHaveLength(0);
    });

    it('draws the band of a line run only where it lies outside areas', () => {
        // through the west border of the area and ending inside it
        const from = { lon: 9.85, lat: 47.31 };
        const intoArea = lineRun([from, { lon: 9.885, lat: 47.31 }]);
        const [band] = buildPistes([area([outer]), intoArea], model, { ...DEFAULT_RENDERING_STYLE.runs, estimatedWidth: 20 }).surfaces;
        const xs = band!.positions.filter((_, i) => i % 3 === 0);

        expect(Math.min(...xs)).toBeCloseTo(projection.toLocal(from, 0).x, 2);
        // half the width into the area, so its end is hidden below it
        const border = projection.toLocal({ lon: 9.86, lat: 47.31 }, 0).x;
        expect(Math.max(...xs)).toBeCloseTo(border + 10, 2);
        // the outline stops at the area, whatever its colour
        const outlineXs = band!.outline!.positions.filter((_, i) => i % 3 === 0);
        expect(Math.max(...outlineXs)).toBeCloseTo(border, 2);
    });

    it('draws a band on both sides of an area the line run passes through', () => {
        const through = lineRun([
            { lon: 9.85, lat: 47.31 },
            { lon: 9.91, lat: 47.31 },
        ]);
        const [band] = buildPistes([area([outer]), through], model, { ...DEFAULT_RENDERING_STYLE.runs, estimatedWidth: 20 }).surfaces;
        const outside = localArea(square(9.85, 47.31, 9.86, 47.3101)) / localArea(square(9.85, 47.31, 9.91, 47.3101));
        const [all] = buildPistes([through], model, { ...DEFAULT_RENDERING_STYLE.runs, estimatedWidth: 20 }).surfaces;

        // both pieces, each reaching 10 m into the area
        expect(projectedArea(band!)).toBeCloseTo(projectedArea(all!) * 2 * outside + 2 * 10 * 20, -2);
    });

    it('styles the outlines', () => {
        const outlines = buildPistes([area([outer])], model, {
            ...DEFAULT_RENDERING_STYLE.runs,
            outlineOpacity: 0.3,
            outlineWidth: 1,
        }).surfaces[1]!.outline!;

        expect([outlines.opacity, outlines.width]).toEqual([1, 1]);
        expect(Array.from(outlines.colors.slice(0, 3))).toEqual(
            channelsOf(onWhite(DEFAULT_RENDERING_STYLE.runs.colors.difficulty.blue, 0.3))
        );
    });

    it('draws the centre lines of line runs, inside areas too', () => {
        const inside = lineRun([
            { lon: 9.885, lat: 47.285 },
            { lon: 9.895, lat: 47.315 },
        ]);
        const { centerLines } = buildPistes([area([outer]), inside], model, {
            ...DEFAULT_RENDERING_STYLE.runs,
            centerLineOpacity: 0.8,
            centerLineWidth: 3,
        });

        expect(centerLines.positions.length).toBeGreaterThan(0);
        expect([centerLines.opacity, centerLines.width]).toEqual([1, 3]);
        const { red } = DEFAULT_RENDERING_STYLE.runs.colors.difficulty;
        expect(Array.from(centerLines.colors.slice(0, 3))).toEqual(channelsOf(onWhite(red, 0.8)));
    });

    it('leaves parts with opacity 0 empty instead of drawing them white', () => {
        const line = lineRun([
            { lon: 9.84, lat: 47.33 },
            { lon: 9.93, lat: 47.33 },
        ]);
        const { surfaces, centerLines } = buildPistes([area([outer]), line], model, {
            ...DEFAULT_RENDERING_STYLE.runs,
            areaOpacity: 0,
            outlineOpacity: 0,
            centerLineOpacity: 0,
        });

        expect(surfaces.map((surface) => surface.positions.length)).toEqual([0, 0]);
        expect(surfaces.map((surface) => surface.outline!.positions.length)).toEqual([0, 0]);
        expect(centerLines.positions).toHaveLength(0);
    });

    it('draws a band of the estimated width around other line runs', () => {
        const westToEast = lineRun([
            { lon: 9.84, lat: 47.33 },
            { lon: 9.93, lat: 47.33 },
        ]);
        const { surfaces } = buildPistes([westToEast], model, { ...DEFAULT_RENDERING_STYLE.runs, estimatedWidth: 20, areaOpacity: 0.2 });
        const band = surfaces[0]!;
        const xs = band.positions.filter((_, i) => i % 3 === 0);
        const length = Math.max(...xs) - Math.min(...xs);
        const zs = band.positions.filter((_, i) => i % 3 === 2);

        expect(band.opacity).toBe(1);
        expect(Array.from(band.colors.slice(0, 3))).toEqual(channelsOf(onWhite(DEFAULT_RENDERING_STYLE.runs.colors.difficulty.red, 0.2)));
        expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(20, 3);
        expect(projectedArea(band)).toBeCloseTo(length * 20, -2);
    });

    it('lays bands on the terrain everywhere, like areas, also across a low-poly mesh', () => {
        const lowPoly = simplifyTerrainModel(model, buildTerrainMesh(grid.values, size, size, 30));
        const curvy = lineRun([
            { lon: 9.84, lat: 47.33 },
            { lon: 9.9, lat: 47.331 },
            { lon: 9.901, lat: 47.3 },
            { lon: 9.86, lat: 47.29 },
        ]);
        for (const terrain of [model, lowPoly]) {
            const [band] = buildPistes([curvy], terrain, { ...DEFAULT_RENDERING_STYLE.runs, offset: 1, estimatedWidth: 200 }).surfaces;
            const { positions, indices } = band!;
            expect(indices.length).toBeGreaterThan(0);
            for (let t = 0; t < indices.length; t += 3) {
                const centre = [0, 1, 2].map((axis) => [0, 1, 2].reduce((sum, k) => sum + positions[indices[t + k]! * 3 + axis]!, 0) / 3);
                expect(centre[1]).toBeCloseTo(terrainHeightAt(terrain, centre[0]!, centre[2]!) + 1, 2);
            }
        }
    });

    it('fills a closed line run segment by segment', () => {
        const loop = lineRun([
            { lon: 9.86, lat: 47.29 },
            { lon: 9.91, lat: 47.29 },
            { lon: 9.91, lat: 47.33 },
            { lon: 9.86, lat: 47.29 },
        ]);
        const [band] = buildPistes([loop], model, { ...DEFAULT_RENDERING_STYLE.runs, estimatedWidth: 50, outlineOpacity: 0.5 }).surfaces;

        // the inside of the loop (half the square) stays free
        expect(projectedArea(band!)).toBeGreaterThan(0);
        expect(projectedArea(band!)).toBeLessThan(localArea(square(9.86, 47.29, 9.91, 47.33)) / 2);
        expect(band!.outline!.positions.length).toBeGreaterThan(0);
    });

    it('draws the easier of overlapping runs first, so it shows where they overlap (blue > red > black)', () => {
        const crossing = (difficulty: string, from: GeoPoint, to: GeoPoint): SkiRun => ({ ...lineRun([from, to]), difficulty });
        const black = crossing('advanced', { lon: 9.84, lat: 47.33 }, { lon: 9.93, lat: 47.33 });
        const red = crossing('intermediate', { lon: 9.885, lat: 47.28 }, { lon: 9.885, lat: 47.35 });
        const blue = crossing('easy', { lon: 9.86, lat: 47.3 }, { lon: 9.91, lat: 47.34 });
        const style = { ...DEFAULT_RENDERING_STYLE.runs, areaOpacity: 0.5 };
        const [band] = buildPistes([black, red, blue], model, style).surfaces;
        const { difficulty } = style.colors;
        const colorOfTriangle = (t: number): number[] =>
            Array.from(band!.colors.slice(band!.indices[t * 3]! * 3, band!.indices[t * 3]! * 3 + 3));
        const order = Array.from({ length: band!.indices.length / 3 }, (_, t) => colorOfTriangle(t).join());

        const first = (color: number): number => order.indexOf(channelsOf(onWhite(color, 0.5)).join());
        expect(first(difficulty.blue)).toBe(0);
        expect(first(difficulty.red)).toBeGreaterThan(first(difficulty.blue));
        expect(first(difficulty.black)).toBeGreaterThan(first(difficulty.red));
    });

    it('colours bands in the convention of the ski area (FR-FEAT-003)', () => {
        const style = { ...DEFAULT_RENDERING_STYLE.runs, areaOpacity: 0.5 };
        const easy: SkiRun = {
            ...lineRun([
                { lon: 9.86, lat: 47.3 },
                { lon: 9.91, lat: 47.34 },
            ]),
            difficulty: 'easy',
        };

        const [band] = buildPistes([easy], model, style, 'north_america').surfaces;

        expect(Array.from(band!.colors.slice(0, 3))).toEqual(channelsOf(onWhite(style.colors.difficulty.green, 0.5)));
    });

    it('leaves out the border between runs of the same colour, so they read as one run', () => {
        const style = { ...DEFAULT_RENDERING_STYLE.runs, outlineOpacity: 0.5 };
        // two easy areas sharing the edge at lon 9.88, and an overlapping band of the same colour
        const left = area([square(9.86, 47.29, 9.88, 47.31)]);
        const right = area([square(9.88, 47.29, 9.9, 47.31)]);
        const outline = (runs: SkiRun[]): Float32Array => buildPistes(runs, model, style).surfaces[1]!.outline!.positions;
        const sharedEdge = projection.toLocal({ lon: 9.88, lat: 47.3 }, 0).x;
        // segments (pairs of points) running along the shared edge
        const onSharedEdge = (positions: Float32Array): number =>
            Array.from({ length: positions.length / 6 }, (_, i) => [positions[i * 6]!, positions[i * 6 + 3]!]).filter((xs) =>
                xs.every((x) => Math.abs(x - sharedEdge) < 0.01)
            ).length;

        expect(onSharedEdge(outline([left]))).toBeGreaterThan(0);
        expect(onSharedEdge(outline([left, right]))).toBe(0);
        // another colour keeps its border
        expect(onSharedEdge(outline([left, { ...right, difficulty: 'advanced' }]))).toBeGreaterThan(0);
    });

    it('leaves out the outline of a band inside a band of the same colour', () => {
        const style = { ...DEFAULT_RENDERING_STYLE.runs, outlineOpacity: 0.5, estimatedWidth: 400 };
        const long = lineRun([
            { lon: 9.86, lat: 47.3 },
            { lon: 9.91, lat: 47.3 },
        ]);
        // crosses the long run in the middle; the borders inside the other band lie within 250 m of the crossing
        const cross = lineRun([
            { lon: 9.885, lat: 47.29 },
            { lon: 9.885, lat: 47.31 },
        ]);
        const centre = projection.toLocal({ lon: 9.885, lat: 47.3 }, 0);
        const nearCentre = (runs: SkiRun[]): number => {
            const { positions } = buildPistes(runs, model, style).surfaces[0]!.outline!;
            return Array.from({ length: positions.length / 3 }, (_, i) => i).filter(
                (i) => Math.hypot(positions[i * 3]! - centre.x, positions[i * 3 + 2]! - centre.z) < 250
            ).length;
        };

        expect(nearCentre([long, { ...cross, difficulty: 'advanced' }])).toBeGreaterThan(0);
        expect(nearCentre([long, cross])).toBe(0);
    });

    it('draws runs through tunnels only as dashed lines coloured like the outlines (map convention)', () => {
        const tunnel: SkiRun = {
            ...lineRun([
                { lon: 9.84, lat: 47.33 },
                { lon: 9.93, lat: 47.33 },
            ]),
            tunnel: true,
        };
        const { surfaces, centerLines, tunnels } = buildPistes([tunnel], model, {
            ...DEFAULT_RENDERING_STYLE.runs,
            centerLineOpacity: 0.5,
            outlineOpacity: 0.4,
            outlineWidth: 2,
            tunnelDashM: 50,
        });

        expect(surfaces.map((surface) => surface.positions.length)).toEqual([0, 0]);
        expect(centerLines.positions).toHaveLength(0);
        expect(tunnels.positions.length).toBeGreaterThan(0);
        expect(tunnels.width).toBe(2);
        const { red } = DEFAULT_RENDERING_STYLE.runs.colors.difficulty;
        expect(Array.from(tunnels.colors.slice(0, 3))).toEqual(channelsOf(onWhite(red, 0.4)));
        // every dash lies on the terrain, raised by the offset
        for (let i = 0; i < tunnels.positions.length; i += 3) {
            const [x, y, z] = [tunnels.positions[i]!, tunnels.positions[i + 1]!, tunnels.positions[i + 2]!];
            expect(y).toBeCloseTo(terrainHeightAt(model, x, z) + DEFAULT_RENDERING_STYLE.runs.offset, 3);
        }
    });

    it('ignores runs outside the terrain', () => {
        const outside = lineRun([
            { lon: 11, lat: 48 },
            { lon: 11.1, lat: 48.1 },
        ]);
        const { surfaces } = buildPistes([outside, area([square(11, 48, 11.1, 48.1)])], model, {
            ...DEFAULT_RENDERING_STYLE.runs,
            outlineOpacity: 0.5,
        });

        expect(surfaces.every((surface) => surface.positions.length === 0)).toBe(true);
        expect(surfaces.every((surface) => surface.outline!.positions.length === 0)).toBe(true);
    });
});

describe('dashes', () => {
    it('splits a polyline into dashes and gaps of equal length, across its vertices', () => {
        const result = dashes(
            [
                { x: 0, z: 0 },
                { x: 15, z: 0 },
                { x: 15, z: 20 },
            ],
            10
        );

        expect(result).toEqual([
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
            ],
            [
                { x: 15, z: 5 },
                { x: 15, z: 15 },
            ],
        ]);
    });

    it('keeps a dash cut short by the end, and a dash bending around a vertex', () => {
        const result = dashes(
            [
                { x: 0, z: 0 },
                { x: 25, z: 0 },
                { x: 25, z: 3 },
            ],
            10
        );

        expect(result).toEqual([
            [
                { x: 0, z: 0 },
                { x: 10, z: 0 },
            ],
            [
                { x: 20, z: 0 },
                { x: 25, z: 0 },
                { x: 25, z: 3 },
            ],
        ]);
    });

    it('returns nothing for a single point', () => {
        expect(dashes([{ x: 0, z: 0 }], 10)).toEqual([]);
    });
});
