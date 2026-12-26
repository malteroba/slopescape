import { describe, expect, it } from 'vitest';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Dam } from '@/domain/map-data/dam';
import type { Road } from '@/domain/map-data/road';
import { buildDamWalls, clearDamGround, layDams, layRoadsOnDams } from '@/domain/map-features/dam-walls';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type TerrainModel, buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const style = { ...DEFAULT_RENDERING_STYLE.dams, crownWidth: 6, minHeight: 10 };
const roadStyle = DEFAULT_RENDERING_STYLE.roads;
const LAKE_M = 1640;
const VALLEY_M = 1600;
const CROWN_M = 1660;
const COUNT = 61;
const CELL_M = 10;
const metre = 1 / 111_195;
const lonMetre = metre / Math.cos((47.3 * Math.PI) / 180);
/** Metres east and south of 9.86/47.3. */
const at = (x: number, z: number): GeoPoint => ({ lon: 9.86 + x * lonMetre, lat: 47.3 - z * metre });

/**
 * A dam running west to east with the reservoir in the south, in a valley whose sides rise beyond ±150 m; smeared over the
 * samples beside it as in the elevation data.
 */
function terrainGrid(crownM = CROWN_M, bend: (x: number) => number = () => 0): ElevationGrid {
    const half = (COUNT * CELL_M) / 2;
    const values = Float32Array.from({ length: COUNT * COUNT }, (_, i) => {
        const x = ((i % COUNT) + 0.5) * CELL_M - half;
        const z = (Math.floor(i / COUNT) + 0.5) * CELL_M - half - bend(x);
        const side = VALLEY_M + Math.max(Math.abs(x) - 150, 0) * 2;
        const ground = Math.max(z > 0 ? LAKE_M : VALLEY_M, side);
        return Math.abs(z) <= 10 ? Math.max(ground, crownM) : ground;
    });
    const [southWest, northEast] = [at(-half, half), at(half, -half)];
    const bbox = { minLon: southWest.lon, minLat: southWest.lat, maxLon: northEast.lon, maxLat: northEast.lat };
    return { bbox, width: COUNT, height: COUNT, values, minElevation: VALLEY_M, maxElevation: values.reduce((a, b) => Math.max(a, b)) };
}

const model = (grid: ElevationGrid, exaggeration = 1, depths?: Float32Array): TerrainModel =>
    buildTerrainModel(grid, new HypsometricPalette(), exaggeration, depths);

/** Footprint between z = -12 (valley) and z = 10 (reservoir). */
const dam = (halfThickness = 11): Dam => ({
    id: 'way/1',
    ring: [
        at(-180, -1 - halfThickness),
        at(0, -1 - halfThickness),
        at(180, -1 - halfThickness),
        at(180, -1 + halfThickness),
        at(-180, -1 + halfThickness),
    ],
});

type Corner = { x: number; y: number; z: number };
const minus = (a: Corner, b: Corner): Corner => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

/** A dam bent towards the reservoir with a radius of about 270 m. */
const bow = (x: number): number => 60 * (1 - Math.min(Math.abs(x) / 180, 1) ** 2);
const alongArch = Array.from({ length: 37 }, (_, i) => -180 + i * 10);
const arch: Dam = {
    id: 'way/2',
    ring: [...alongArch.map((x) => at(x, bow(x) - 12)), ...alongArch.map((x) => at(x, bow(x) + 10)).reverse()],
};

const corners = ({ positions }: SolidMesh): Corner[] =>
    Array.from({ length: positions.length / 3 }, (_, i) => ({ x: positions[i * 3]!, y: positions[i * 3 + 1]!, z: positions[i * 3 + 2]! }));

/** Six times the volume; positive if the faces of the closed mesh look outwards. */
function volume(mesh: SolidMesh): number {
    const points = corners(mesh);
    let sum = 0;
    for (let i = 0; i < points.length; i += 3) {
        const [a, b, c] = [points[i]!, points[i + 1]!, points[i + 2]!];
        sum += a.x * (b.y * c.z - b.z * c.y) + a.y * (b.z * c.x - b.x * c.z) + a.z * (b.x * c.y - b.y * c.x);
    }
    return sum;
}

describe('layDams (FR-FEAT-025)', () => {
    it('finds the reservoir side and the crown from the elevations', () => {
        const [wall] = layDams([dam()], model(terrainGrid()), style);

        expect(wall!.crownM).toBeCloseTo(CROWN_M, 0);
        const middle = wall!.sections[Math.floor(wall!.sections.length / 2)]!;
        expect(middle.upstream.z).toBeCloseTo(10, 0);
        expect(middle.downstream.z).toBeCloseTo(-12, 0);
        expect(middle.upstreamM).toBeCloseTo(LAKE_M, 0);
        expect(middle.downstreamM).toBeCloseTo(VALLEY_M, 0);
    });

    it('leaves low dams and broad embankments to the terrain', () => {
        const high = model(terrainGrid());

        expect(layDams([dam()], high, { ...style, minHeight: 80 })).toEqual([]);
        expect(layDams([dam(60)], high, style)).toEqual([]);
        // 60 m high: a rock fill 80 m thick, and a massive wall of 60 m
        expect(layDams([dam(40)], high, style)).toEqual([]);
        expect(layDams([dam(30)], high, style)).toHaveLength(1);
    });
});

describe('buildDamWalls (FR-FEAT-025)', () => {
    it('builds a closed body with a level crown, upright towards the reservoir and leaning towards the valley', () => {
        const mesh = buildDamWalls([dam()], model(terrainGrid()), style);
        const points = corners(mesh);
        const top = Math.max(...points.map((p) => p.y));
        const crown = points.filter((p) => p.y === top);
        const lowest = Math.min(...points.map((p) => p.y));
        const bottom = points.filter((p) => p.y === lowest);

        expect(top).toBeCloseTo(CROWN_M, 0);
        expect(Math.max(...crown.map((p) => p.z)) - Math.min(...crown.map((p) => p.z))).toBeCloseTo(style.crownWidth, 1);
        expect(Math.max(...bottom.map((p) => p.z))).toBeCloseTo(Math.max(...crown.map((p) => p.z)), 1);
        expect(Math.min(...bottom.map((p) => p.z))).toBeLessThan(-12);
        expect(lowest).toBeLessThan(VALLEY_M);
        expect(volume(mesh)).toBeGreaterThan(0);
    });

    it('draws an arch in pieces of the set length with flat faces', () => {
        const points = corners(buildDamWalls([arch], model(terrainGrid(CROWN_M, bow)), { ...style, pieceLength: 40 }));
        const crown = Math.max(...points.map((p) => p.y));
        const joints = new Set(points.filter((p) => p.y > crown - 0.01).map((p) => `${p.x.toFixed(1)}/${p.z.toFixed(1)}`));

        // 385 m in ten pieces of about 40 m: two corners of the crown at each of their eleven ends
        expect(joints.size).toBe(22);
        // both triangles of a face lie in one plane
        for (let i = 0; i + 5 < points.length; i += 6) {
            const [a, b, c, ...others] = points.slice(i, i + 6) as [Corner, Corner, Corner, Corner, Corner, Corner];
            const [u, v] = [minus(b, a), minus(c, a)];
            const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
            const length = Math.hypot(normal.x, normal.y, normal.z);
            for (const p of others) {
                const d = minus(p, a);
                expect(Math.abs(d.x * normal.x + d.y * normal.y + d.z * normal.z) / length).toBeLessThan(0.05);
            }
        }
    });

    it('gives straight walls pillars and blocks in different shades, arches neither', () => {
        const straight = buildDamWalls([dam()], model(terrainGrid()), style);
        const curved = buildDamWalls([arch], model(terrainGrid(CROWN_M, bow)), style);
        const shades = ({ colors }: SolidMesh): number =>
            new Set(Array.from({ length: colors.length / 3 }, (_, i) => colors[3 * i]!.toFixed(4))).size;

        expect(shades(straight)).toBeGreaterThan(5);
        expect(shades(curved)).toBe(1);
        expect(straight.positions.length).toBeGreaterThan(curved.positions.length * 1.5);
    });

    it('goes down to where the face meets the ground in a gorge beyond the footprint', () => {
        const grid = terrainGrid();
        // 80 m deep, from 40 m north of the dam
        const values = grid.values.map((value, i) => {
            const x = ((i % COUNT) + 0.5 - COUNT / 2) * CELL_M;
            const z = (Math.floor(i / COUNT) + 0.5 - COUNT / 2) * CELL_M;
            return Math.abs(x) < 60 && z < -40 ? value - 80 : value;
        });
        const thick = dam(28);
        const [flat] = layDams([thick], model(grid), style);
        const [deep] = layDams([thick], model({ ...grid, values }), style);

        expect(deep!.footM).toBeLessThan(flat!.footM - 10);
        expect(Math.min(...corners(buildDamWalls([thick], model({ ...grid, values }), style)).map((p) => p.y))).toBeLessThan(deep!.footM);
    });

    it('draws a dam that was cut down after the survey lower', () => {
        const [cut] = layDams([{ ...dam(), id: 'way/130854449' }], model(terrainGrid(CROWN_M + 52)), style);

        expect(cut!.crownM).toBeCloseTo(CROWN_M, 0);
    });

    it('is closed where the wall thins out to nothing at its ends', () => {
        const pointed: Dam = { id: 'way/3', ring: [at(-170, 0), at(-60, -12), at(60, -12), at(170, 0), at(60, 10), at(-60, 10)] };
        const points = corners(buildDamWalls([pointed], model(terrainGrid()), { ...style, pieceLength: 20 }));
        const reservoirFaces = [];
        for (let i = 0; i < points.length; i += 3) {
            const [a, b, c] = [points[i]!, points[i + 1]!, points[i + 2]!];
            const [u, v] = [minus(b, a), minus(c, a)];
            const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
            // upright faces along the wall
            if (Math.abs(normal.y) < 1e-3 && Math.abs(normal.z) > 5 * Math.abs(normal.x)) reservoirFaces.push(normal.z);
        }

        expect(reservoirFaces.length).toBeGreaterThan(0);
        expect(reservoirFaces.every((z) => z > 0)).toBe(true);
    });

    it('follows the vertical exaggeration', () => {
        const mesh = buildDamWalls([dam()], model(terrainGrid(), 2), style);

        expect(Math.max(...corners(mesh).map((p) => p.y))).toBeCloseTo(2 * CROWN_M, 0);
    });

    it('is empty without dams', () => {
        expect(buildDamWalls([], model(terrainGrid()), style).positions).toHaveLength(0);
    });
});

describe('clearDamGround (FR-FEAT-025)', () => {
    it('lowers the smeared wall to the ground on both sides and keeps the valley sides', () => {
        const surveyed = terrainGrid();
        const cleared = clearDamGround(surveyed, [dam()], style)!;
        const ground = model(cleared.grid);

        expect(terrainHeightAt(ground, 0, 20)).toBeCloseTo(LAKE_M, 0);
        expect(terrainHeightAt(ground, 0, -10)).toBeLessThan(VALLEY_M + 10);
        expect(terrainHeightAt(ground, 0, 5)).toBeLessThan(CROWN_M - 10);
        expect(terrainHeightAt(ground, 250, 0)).toBeCloseTo(terrainHeightAt(model(surveyed), 250, 0), 5);
        cleared.depths.forEach((depth, i) => {
            if (cleared.grid.values[i]! + depth !== surveyed.values[i]) throw new Error(`depth of sample ${i} is wrong`);
        });
        expect(cleared.fine.mask.some((value) => value === 1)).toBe(true);
    });

    it('gives the same wall on the lowered ground', () => {
        const surveyed = terrainGrid();
        const { grid, depths } = clearDamGround(surveyed, [dam()], style)!;

        const [before] = layDams([dam()], model(surveyed), style);
        const [after] = layDams([dam()], model(grid, 1, depths), style);

        expect(after!.crownM).toBeCloseTo(before!.crownM, 0);
    });

    it('is undefined where no dam is drawn', () => {
        expect(clearDamGround(terrainGrid(), [], style)).toBeUndefined();
        expect(clearDamGround(terrainGrid(), [dam()], { ...style, minHeight: 80 })).toBeUndefined();
    });
});

describe('layRoadsOnDams (FR-FEAT-025)', () => {
    const { grid, depths } = clearDamGround(terrainGrid(), [dam()], style)!;
    const ground = model(grid, 1, depths);
    const walls = layDams([dam()], ground, style);
    const road = (line: GeoPoint[]): Road => ({ id: 'way/2', roadClass: 'service', line });

    it('leads a road over the crown and leaves its ends on the terrain', () => {
        const { bridges, roads } = layRoadsOnDams([road([at(-260, 4), at(260, 4)])], walls, ground, roadStyle);

        expect(bridges).toHaveLength(1);
        const { points, width } = bridges[0]!;
        expect(width).toBe(roadStyle.widths.service);
        expect(points[Math.floor(points.length / 2)]!.y).toBeCloseTo(CROWN_M + roadStyle.offset, 0);
        expect(points[0]!.y).toBeCloseTo(terrainHeightAt(ground, points[0]!.x, points[0]!.z) + roadStyle.offset, 5);
        expect(roads.map(({ id }) => id)).toEqual(['way/2', 'way/2']);
    });

    it('leaves roads that only touch or cross the dam as they are', () => {
        const crossing = road([at(0, -100), at(0, 100)]);

        expect(layRoadsOnDams([crossing], walls, ground, roadStyle)).toEqual({ bridges: [], roads: [crossing] });
    });
});
