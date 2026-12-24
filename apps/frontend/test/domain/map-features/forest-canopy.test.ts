import { describe, expect, it } from 'vitest';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Building } from '@/domain/map-data/building';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import type { ForestClearings } from '@/domain/map-features/forest-aisles';
import { buildForest } from '@/domain/map-features/forest-canopy';
import { hexToRgb } from '@/domain/shared/color';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const grid: ElevationGrid = {
    bbox,
    width: 3,
    height: 3,
    values: new Float32Array(9).fill(1500),
    minElevation: 1500,
    maxElevation: 1500,
};
const model = buildTerrainModel(grid, new HypsometricPalette());
const style = { ...DEFAULT_RENDERING_STYLE, forest: { ...DEFAULT_RENDERING_STYLE.forest, cellSize: 10 } };

/** About 380 m × 400 m around the centre of the region. */
const square: GeoPoint[] = [
    { lon: 9.8825, lat: 47.3055 },
    { lon: 9.8875, lat: 47.3055 },
    { lon: 9.8875, lat: 47.3095 },
    { lon: 9.8825, lat: 47.3095 },
    { lon: 9.8825, lat: 47.3055 },
];
const forest: LandCoverFeature = { id: 'way/1', type: 'area', kind: 'forest', rings: [square] };
const noClearings: ForestClearings = { skiFeatures: [], buildings: [], roads: [], water: [] };
const throughTheMiddle = [
    { lon: 9.885, lat: 47.304 },
    { lon: 9.885, lat: 47.311 },
];

type Vec = [number, number, number];

/** The points of every triangle, indexed or not. */
function triangles(mesh: SolidMesh): Vec[][] {
    const point = (index: number): Vec => Array.from(mesh.positions.slice(index * 3, index * 3 + 3)) as Vec;
    const indices = mesh.indices ?? Uint32Array.from({ length: mesh.positions.length / 3 }, (_, k) => k);
    const result: Vec[][] = [];
    for (let k = 0; k < indices.length; k += 3) result.push([point(indices[k]!), point(indices[k + 1]!), point(indices[k + 2]!)]);
    return result;
}

function normal([a, b, c]: Vec[]): Vec {
    const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]];
    const v = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
    return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
}

/** Map area covered by triangles facing up, i.e. the canopy and tree tops. */
const coveredArea = (mesh: SolidMesh): number =>
    triangles(mesh)
        .map(normal)
        .reduce((sum, [, y]) => sum + Math.max(0, y) / 2, 0);

/** Brightness of every point relative to `color` (green channel). */
function shades(mesh: SolidMesh, color: number): number[] {
    const [, g] = hexToRgb(color);
    const result: number[] = [];
    for (let i = 1; i < mesh.colors.length; i += 3) result.push(mesh.colors[i]! / g);
    return result;
}

describe('buildForest', () => {
    it('leaves out canopy patches below the minimum area (FR-FEAT-005)', () => {
        // about 30 m × 33 m ≈ 1000 m²
        const copse: GeoPoint[] = [
            { lon: 9.885, lat: 47.307 },
            { lon: 9.8854, lat: 47.307 },
            { lon: 9.8854, lat: 47.3073 },
            { lon: 9.885, lat: 47.3073 },
        ];
        const small: LandCoverFeature = { id: 'way/3', type: 'area', kind: 'forest', rings: [copse] };
        const withMinimum = (minPatchAreaM2: number): typeof style => ({ ...style, forest: { ...style.forest, minPatchAreaM2 } });

        expect(buildForest([small], noClearings, model, withMinimum(500)).positions.length).toBeGreaterThan(0);
        expect(buildForest([small], noClearings, model, withMinimum(2000)).positions).toHaveLength(0);
        expect(buildForest([forest], noClearings, model, withMinimum(2000)).positions.length).toBeGreaterThan(0);
    });

    it('builds nothing without forest areas', () => {
        const meadow: LandCoverFeature = { id: 'way/2', type: 'area', kind: 'grassland', rings: [square] };

        expect(buildForest([meadow], noClearings, model, style).positions).toHaveLength(0);
    });

    it('covers the forest area with a canopy facing up', () => {
        const mesh = buildForest([forest], noClearings, model, style);
        const tops = triangles(mesh).filter((t) => normal(t)[1] > 1e-6);

        expect(mesh.positions.length).toBeGreaterThan(0);
        expect(mesh.colors).toHaveLength(mesh.positions.length);
        // the smoothed edge loses a little at the corners
        expect(coveredArea(mesh)).toBeGreaterThan(0.9 * 380 * 445);
        expect(coveredArea(mesh)).toBeLessThan(1.1 * 380 * 445);
        expect(tops.length).toBeGreaterThan(0);
    });

    it('closes the canopy with walls down to the ground', () => {
        const mesh = buildForest([forest], noClearings, model, style);
        const walls = triangles(mesh).filter((t) => Math.abs(normal(t)[1]) < 1e-6);

        expect(walls.length).toBeGreaterThan(0);
        const brightness = shades(mesh, style.forest.colors.canopy);
        // canopy 0.88–1.12, walls 0.8
        expect(brightness.every((shade) => (shade > 0.87 && shade < 1.13) || Math.abs(shade - 0.8) < 1e-4)).toBe(true);
        expect(brightness.some((shade) => Math.abs(shade - 0.8) < 1e-4)).toBe(true);
    });

    it('gives every facet one colour', () => {
        const { colors } = buildForest([forest], noClearings, model, style);

        for (let k = 0; k < colors.length; k += 9) {
            expect(colors.slice(k + 3, k + 6)).toEqual(colors.slice(k, k + 3));
            expect(colors.slice(k + 6, k + 9)).toEqual(colors.slice(k, k + 3));
        }
    });

    it('has fewer, larger facets with a larger facet size', () => {
        const count = (facetSize: number): number =>
            triangles(buildForest([forest], noClearings, model, { ...style, forest: { ...style.forest, facetSize } })).length;

        expect(count(100)).toBeLessThan(0.6 * count(50));
    });

    it('stays above the ground where a ridge crosses the forest', () => {
        const size = 101;
        const middle = (size - 1) / 2;
        // a ridge of 45 m running north-south through the forest, 5 samples (≈ 380 m) wide
        const values = Float32Array.from(
            { length: size * size },
            (_, k) => 1500 + 45 * Math.max(0, 1 - Math.abs((k % size) - middle) / 2.5)
        );
        const ridge = buildTerrainModel({ ...grid, width: size, height: size, values, maxElevation: 1545 }, new HypsometricPalette());

        const tops = triangles(buildForest([forest], noClearings, ridge, style)).filter((t) => normal(t)[1] > 1e-6);

        expect(tops.length).toBeGreaterThan(0);
        for (const t of tops) {
            const [x, y, z] = [0, 1, 2].map((axis) => t.reduce((sum, v) => sum + v[axis]! / 3, 0)) as Vec;
            expect(y).toBeGreaterThan(terrainHeightAt(ridge, x, z));
        }
    });

    it('has no holes: every edge above the wall bottoms is shared by a triangle in the opposite direction', () => {
        const lift: SkiFeature = { kind: 'lift', liftType: 'chair_lift', lines: [throughTheMiddle] };
        const mesh = buildForest([forest], { ...noClearings, skiFeatures: [lift] }, model, style);
        const key = (v: Vec): string => v.join(',');
        const edges = new Set<string>();
        const open: string[] = [];
        const all = triangles(mesh);
        for (const t of all) t.forEach((v, k) => edges.add(`${key(v)}|${key(t[(k + 1) % 3]!)}`));
        // wall bottoms reach below the ground and are left open
        const bottom = (v: Vec): boolean => v[1] < terrainHeightAt(model, v[0], v[2]);
        for (const t of all) {
            t.forEach((a, k) => {
                const b = t[(k + 1) % 3]!;
                if (!(bottom(a) && bottom(b)) && !edges.has(`${key(b)}|${key(a)}`)) open.push(`${key(a)}|${key(b)}`);
            });
        }

        expect(all.length).toBeGreaterThan(0);
        expect(open).toEqual([]);
    });

    it('is deterministic', () => {
        const first = buildForest([forest], noClearings, model, style);
        const second = buildForest([forest], noClearings, model, style);

        expect(second.positions).toEqual(first.positions);
        expect(second.colors).toEqual(first.colors);
    });

    it('cuts aisles for lifts and runs', () => {
        const uncut = coveredArea(buildForest([forest], noClearings, model, style));
        const lift: SkiFeature = { kind: 'lift', liftType: 'chair_lift', lines: [throughTheMiddle] };
        const run: SkiFeature = { kind: 'run', uses: ['downhill'], isArea: false, lines: [throughTheMiddle] };

        const withLift = coveredArea(buildForest([forest], { ...noClearings, skiFeatures: [lift] }, model, style));
        const withRun = coveredArea(buildForest([forest], { ...noClearings, skiFeatures: [run] }, model, style));

        expect(withLift).toBeLessThan(uncut - 0.5 * 445 * style.forest.liftClearingWidth);
        expect(withRun).toBeLessThan(uncut - 0.5 * 445 * style.runs.estimatedWidth);
    });

    it('lets ski tours pass through the forest', () => {
        const uncut = buildForest([forest], noClearings, model, style);
        const tour: SkiFeature = { kind: 'run', uses: ['skitour'], isArea: false, lines: [throughTheMiddle] };

        expect(buildForest([forest], { ...noClearings, skiFeatures: [tour] }, model, style).positions).toEqual(uncut.positions);
    });

    it('cuts aisles for roads and rivers, but not for streams', () => {
        const uncut = coveredArea(buildForest([forest], noClearings, model, style));
        const cutBy = (clearings: Partial<ForestClearings>): number =>
            uncut - coveredArea(buildForest([forest], { ...noClearings, ...clearings }, model, style));

        const river = cutBy({ water: [{ id: 'way/2', type: 'line', kind: 'river', line: throughTheMiddle }] });
        expect(cutBy({ roads: [{ id: 'way/3', roadClass: 'primary', line: throughTheMiddle }] })).toBeGreaterThan(
            0.5 * 445 * style.roads.widths.primary
        );
        expect(river).toBeGreaterThan(0.5 * 445 * style.water.riverWidth);
        expect(cutBy({ water: [{ id: 'way/2', type: 'line', kind: 'stream', line: throughTheMiddle }] })).toBe(0);
    });

    it('clears the ground around buildings', () => {
        const uncut = coveredArea(buildForest([forest], noClearings, model, style));
        const hut: Building = { id: 'node/1', category: 'hut', shape: { type: 'point', position: { lon: 9.885, lat: 47.3075 } } };

        expect(coveredArea(buildForest([forest], { ...noClearings, buildings: [hut] }, model, style))).toBeLessThan(uncut - 200);
    });
});

describe('aisles on a coarse mask', () => {
    it.each([20, 40])('keeps a lift aisle narrower than a %i m cell, wherever the lift runs between the grid points', (cellSize) => {
        const coarse = { ...style, forest: { ...style.forest, cellSize } };
        const metresPerDegree = 111_320 * Math.cos((47.3075 * Math.PI) / 180);
        const uncut = coveredArea(buildForest([forest], noClearings, model, coarse));
        // shifted in quarter cells, so that one position lies about half-way between grid columns
        for (const shift of [0, 0.25, 0.5, 0.75]) {
            const lon = 9.885 + (shift * cellSize) / metresPerDegree;
            const lift: SkiFeature = {
                kind: 'lift',
                liftType: 'chair_lift',
                lines: [
                    [
                        { lon, lat: 47.304 },
                        { lon, lat: 47.311 },
                    ],
                ],
            };

            const cut = coveredArea(buildForest([forest], { ...noClearings, skiFeatures: [lift] }, model, coarse));

            expect(cut, `shift ${shift}`).toBeLessThan(uncut - 0.8 * 445 * style.forest.liftClearingWidth);
        }
    });
});

describe('mask fill', () => {
    it('ignores areas beside the grid (regression: the first row wrapped around to the end of the mask)', () => {
        // west of the region, across its northern edge, i.e. the first row of the mask
        const west: LandCoverFeature = {
            id: 'way/9',
            type: 'area',
            kind: 'forest',
            rings: [
                [
                    { lon: 9.8, lat: 47.34 },
                    { lon: 9.82, lat: 47.34 },
                    { lon: 9.82, lat: 47.38 },
                    { lon: 9.8, lat: 47.38 },
                ],
            ],
        };

        // coarse cells keep the test fast even when the bug fills the whole mask
        const coarse = { ...style, forest: { ...style.forest, cellSize: 200 } };

        expect(buildForest([forest, west], noClearings, model, coarse)).toEqual(buildForest([forest], noClearings, model, coarse));
    });
});
