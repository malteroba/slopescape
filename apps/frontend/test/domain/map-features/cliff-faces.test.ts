import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Cliff } from '@/domain/map-data/cliff';
import { buildCliffFaces } from '@/domain/map-features/cliff-faces';
import type { ForestAisle } from '@/domain/map-features/forest-aisles';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

// about 600 × 600 m with a sample every 6 m
const size = 101;
const span = 606 / 111_195;
const bbox = { minLon: 10, minLat: 47, maxLon: 10 + span / Math.cos((47 * Math.PI) / 180), maxLat: 47 + span };
const style = DEFAULT_RENDERING_STYLE.cliffs;
const ground = DEFAULT_RENDERING_STYLE.landCover;

/** Terrain whose height depends on the metres south of the middle. */
function terrain(heightAt: (south: number) => number): TerrainModel {
    const values = Float32Array.from({ length: size * size }, (_, i) => heightAt((Math.floor(i / size) - (size - 1) / 2) * 6));
    const grid: ElevationGrid = {
        bbox,
        width: size,
        height: size,
        values,
        minElevation: Math.min(...values),
        maxElevation: Math.max(...values),
    };
    return buildTerrainModel(grid, new HypsometricPalette());
}
const flat = terrain(() => 1500);
/** Level ground above, a wall of 60° over `reach` metres to the south, level ground below. */
const wall = (reach: number): TerrainModel => terrain((south) => 1500 - 1.73 * Math.min(Math.max(south, 0), reach));

const projection = new LocalProjection(flat.origin);
/** A point by its metres east and south of the middle. */
const at = (x: number, z: number): GeoPoint => {
    const unit = projection.toLocal({ lon: flat.origin.lon + 1, lat: flat.origin.lat + 1 }, 0);
    return { lon: flat.origin.lon + x / unit.x, lat: flat.origin.lat + z / unit.z };
};
const cliff = (...points: [number, number][]): Cliff => ({ id: 'way/1', line: points.map(([x, z]) => at(x, z)) });
/** Eastward: the lower side is south (+z). */
const eastward = cliff([-150, 0], [150, 0]);

type Vec = [number, number, number];

const points = ({ positions }: SolidMesh): Vec[] =>
    Array.from({ length: positions.length / 3 }, (_, i) => Array.from(positions.slice(i * 3, i * 3 + 3)) as Vec);

/** How far the lowest visible point of the middle of the face lies south. */
const reachOf = (mesh: SolidMesh): number =>
    Math.max(
        ...points(mesh)
            .filter(([x]) => Math.abs(x) < 80)
            .map(([, , z]) => z)
    );

/** Edges with only one triangle that are not below the ground. */
function openEdges(mesh: SolidMesh, model: TerrainModel): number {
    const key = (v: Vec): string => v.map((value) => value.toFixed(2)).join(',');
    const all = points(mesh);
    const edges = new Set<string>();
    const sides: [Vec, Vec][] = [];
    for (let k = 0; k < all.length; k += 3) {
        for (const [a, b] of [
            [0, 1],
            [1, 2],
            [2, 0],
        ] as const) {
            edges.add(`${key(all[k + a]!)}|${key(all[k + b]!)}`);
            sides.push([all[k + a]!, all[k + b]!]);
        }
    }
    const isBuried = (v: Vec): boolean => v[1] < terrainHeightAt(model, v[0], v[2]);
    return sides.filter(([a, b]) => !(isBuried(a) && isBuried(b)) && !edges.has(`${key(b)}|${key(a)}`)).length;
}

describe('buildCliffFaces (FR-FEAT-012)', () => {
    it('reaches down on the lower side as far as the terrain is steep, up to the limit', () => {
        const low = reachOf(buildCliffFaces([eastward], wall(15), style, ground));
        const high = reachOf(buildCliffFaces([eastward], wall(33), style, ground));
        const limited = reachOf(buildCliffFaces([eastward], wall(200), style, ground));

        expect(low).toBeGreaterThan(8);
        expect(high).toBeGreaterThan(low + 9);
        expect(limited).toBeLessThanOrEqual(style.maxReach);
        expect(limited).toBeGreaterThan(high);
    });

    it('shows a low face where the elevation data has no steep ground', () => {
        const mesh = buildCliffFaces([eastward], flat, style, ground);
        const highest = Math.max(...points(mesh).map(([, y]) => y));

        expect(highest).toBeGreaterThan(1500.5);
        expect(highest).toBeLessThan(1504);
        expect(reachOf(mesh)).toBeLessThan(10);
    });

    it('starts at the edge of the terrain if the mapped line misses it', () => {
        const above = buildCliffFaces([cliff([-150, -9], [150, -9])], wall(33), style, ground);

        expect(reachOf(above)).toBeGreaterThan(25);
    });

    it('stands out in ribs of different depth', () => {
        const model = wall(33);
        const heights = points(buildCliffFaces([eastward], model, style, ground))
            .filter(([x, , z]) => Math.abs(x) < 100 && z > 2 && z < 20)
            .map(([x, y, z]) => y - terrainHeightAt(model, x, z));

        expect(Math.min(...heights)).toBeGreaterThan(0);
        expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(3);
    });

    it('sinks into the ground at its ends', () => {
        const model = wall(33);
        const ends = points(buildCliffFaces([eastward], model, style, ground)).filter(([x]) => Math.abs(x) > 149.5);

        expect(ends.length).toBeGreaterThan(0);
        for (const [x, y, z] of ends) expect(y).toBeLessThan(terrainHeightAt(model, x, z));
    });

    it('leaves open ground free and goes on behind it', () => {
        const road: ForestAisle = {
            type: 'band',
            line: [
                { x: 10, z: -100 },
                { x: 10, z: 100 },
            ],
            halfWidthM: 5,
            closed: false,
        };
        const pond: ForestAisle = {
            type: 'area',
            rings: [
                [
                    { x: 0, z: -50 },
                    { x: 20, z: -50 },
                    { x: 20, z: 60 },
                    { x: 0, z: 60 },
                ],
            ],
        };
        const eastOf = (clearing: ForestAisle, halfWidth: number): number[] =>
            points(buildCliffFaces([eastward], wall(33), style, ground, [clearing]))
                .map(([x]) => x)
                .filter((x) => Math.abs(x - 10) < halfWidth || x > 60);

        for (const [clearing, halfWidth] of [
            [road, 5],
            [pond, 9],
        ] as const) {
            const xs = eastOf(clearing, halfWidth);
            expect(xs.filter((x) => x < 60)).toEqual([]);
            expect(xs.length).toBeGreaterThan(0);
        }
    });

    it('ends above a run below the cliff', () => {
        const run: ForestAisle = {
            type: 'band',
            line: [
                { x: -200, z: 30 },
                { x: 200, z: 30 },
            ],
            halfWidthM: 8,
            closed: false,
        };

        const mesh = buildCliffFaces([eastward], wall(100), style, ground, [run]);

        expect(mesh.positions.length).toBeGreaterThan(0);
        expect(Math.max(...points(mesh).map(([, , z]) => z))).toBeLessThan(22);
    });

    it('leaves out cliffs outside the terrain', () => {
        expect(buildCliffFaces([cliff([900, 0], [1000, 0])], flat, style, ground).positions).toHaveLength(0);
    });

    it('closes rings and joints of cliffs that continue each other', () => {
        const ring = cliff([-60, -60], [60, -60], [60, 60], [-60, 60], [-60, -60]);
        const parts = [cliff([0, 0], [150, 0]), cliff([-150, 0], [0, 0])];

        expect(openEdges(buildCliffFaces([ring], flat, style, ground), flat)).toBe(0);
        expect(buildCliffFaces(parts, wall(33), style, ground)).toEqual(
            buildCliffFaces([cliff([-150, 0], [0, 0], [150, 0])], wall(33), style, ground)
        );
    });

    it('does not turn over inside tight bends', () => {
        // the lower side lies inside the bend
        const bend = cliff([-60, 40], [-8, 0], [8, 0], [60, 40]);
        const mesh = buildCliffFaces([bend], wall(100), style, ground);
        const all = points(mesh);
        const crossing = Array.from({ length: all.length / 3 }, (_, t) => {
            const [a, b, c] = [all[3 * t]!, all[3 * t + 1]!, all[3 * t + 2]!];
            return (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        }).filter((up) => up < -60);

        expect(crossing).toEqual([]);
    });

    it('keeps the rock colours of the ground at full brightness, lighter on ribs and darker in chimneys', () => {
        const { colors } = buildCliffFaces([eastward], wall(33), { ...style, brightness: 1 }, ground);
        const [dark, light] = [ground.groundRockDark, ground.groundRock].map((color) => ((color >> 8) & 0xff) / 255);

        for (let i = 1; i < colors.length; i += 3) {
            expect(colors[i]).toBeGreaterThan(0.7 * dark!);
            expect(colors[i]).toBeLessThan(1.15 * light!);
        }
    });

    it('is darker than the ground at the crest and passes into it at the foot', () => {
        const model = wall(33);
        const plain = buildCliffFaces([eastward], model, { ...style, brightness: 1 }, ground);
        const dark = buildCliffFaces([eastward], model, { ...style, brightness: 0.5 }, ground);
        const corners = points(dark);
        /** Brightness of the facets of the middle of the face whose centre lies between these metres south, compared with `plain`. */
        const compared = (from: number, to: number): number[] =>
            Array.from({ length: corners.length / 3 }, (_, t) => t).flatMap((t) => {
                const facet = corners.slice(3 * t, 3 * t + 3);
                const [x, , z] = [0, 1, 2].map((axis) => facet.reduce((sum, corner) => sum + corner[axis]!, 0) / 3);
                return Math.abs(x!) < 80 && z! > from && z! < to ? [dark.colors[9 * t]! / plain.colors[9 * t]!] : [];
            });

        expect(Math.max(...compared(5, 12))).toBeLessThan(0.7);
        expect(Math.max(...compared(28, 40))).toBeGreaterThan(0.85);
    });
});
