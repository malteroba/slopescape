import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { SolidMesh } from '@/domain/geometry/solid-mesh';
import type { Building } from '@/domain/map-data/building';
import { LIFT_STATION_HEIGHT_FACTOR, buildBuildingBlocks, buildLiftStationOutlines } from '@/domain/map-features/building-blocks';
import { hexToRgb } from '@/domain/shared/color';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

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
const projection = new LocalProjection(model.origin);
const style = DEFAULT_RENDERING_STYLE.buildings;

/** Closed ring of a roughly 20 m × 10 m footprint; counter-clockwise on the map unless reversed. */
const rectangle = (lon = 9.885, lat = 47.3): GeoPoint[] => [
    { lon, lat },
    { lon: lon + 0.00026, lat },
    { lon: lon + 0.00026, lat: lat + 0.00009 },
    { lon, lat: lat + 0.00009 },
    { lon, lat },
];

const footprint = (ring: GeoPoint[], extra: Partial<Building> = {}): Building => ({
    id: 'way/1',
    category: 'hut',
    shape: { type: 'footprint', ring },
    ...extra,
});

type Vec = [number, number, number];

function triangles(mesh: SolidMesh): Vec[][] {
    const result: Vec[][] = [];
    for (let i = 0; i < mesh.positions.length; i += 9) {
        const p = Array.from(mesh.positions.slice(i, i + 9));
        result.push([p.slice(0, 3), p.slice(3, 6), p.slice(6, 9)] as Vec[]);
    }
    return result;
}

function normal([a, b, c]: Vec[]): Vec {
    const u = [b![0] - a![0], b![1] - a![1], b![2] - a![2]];
    const v = [c![0] - a![0], c![1] - a![1], c![2] - a![2]];
    return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
}

const ys = (mesh: SolidMesh): number[] => Array.from(mesh.positions.filter((_, i) => i % 3 === 1));

function expectOutwardFacing(mesh: SolidMesh): void {
    const all = triangles(mesh);
    const top = Math.max(...ys(mesh));
    const xs = Array.from(mesh.positions.filter((_, i) => i % 3 === 0));
    const zs = Array.from(mesh.positions.filter((_, i) => i % 3 === 2));
    const centre = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    for (const triangle of all) {
        const n = normal(triangle);
        if (triangle.every((p) => p[1] === top)) {
            expect(n[1]).toBeGreaterThan(0);
        } else {
            const mid = [0, 2].map((k) => triangle.reduce((sum, p) => sum + p[k]!, 0) / 3);
            expect(n[0] * (mid[0]! - centre[0]!) + n[2] * (mid[1]! - centre[1]!)).toBeGreaterThan(0);
        }
    }
}

describe('buildBuildingBlocks', () => {
    it('extrudes footprints into closed blocks facing outwards, whichever way the ring runs', () => {
        for (const ring of [rectangle(), rectangle().reverse()]) {
            const mesh = buildBuildingBlocks([footprint(ring)], model, style);

            // 2 roof triangles and 2 per wall
            expect(mesh.positions.length / 9).toBe(2 + 4 * 2);
            expectOutwardFacing(mesh);
        }
    });

    it('stands on the terrain, reaching below its lowest and above its highest ground point', () => {
        const ring = rectangle();
        const mesh = buildBuildingBlocks([footprint(ring, { height: 0.5 })], model, style);
        const ground = ring.map((p) => {
            const { x, z } = projection.toLocal(p, 0);
            return terrainHeightAt(model, x, z);
        });

        expect(Math.min(...ys(mesh))).toBeCloseTo(Math.min(...ground) - 1, 3);
        expect(Math.max(...ys(mesh))).toBeCloseTo(Math.max(...ground) + 1, 3);
    });

    it('takes the height from OSM, else from the levels, else from the category default', () => {
        const heightOf = (extra: Partial<Building>): number => {
            const mesh = buildBuildingBlocks([footprint(rectangle(), extra)], model, style);
            return Math.max(...ys(mesh)) - Math.min(...ys(mesh)) - 1;
        };

        expect(heightOf({ height: 30, levels: 2 })).toBeCloseTo(30, 3);
        expect(heightOf({ levels: 4 })).toBeCloseTo(4 * style.levelHeight, 3);
        expect(heightOf({ category: 'religious' })).toBeCloseTo(style.defaultHeights.religious, 3);
    });

    it('colours blocks by category', () => {
        const mesh = buildBuildingBlocks([footprint(rectangle(), { category: 'accommodation' })], model, style);

        expect(Array.from(mesh.colors.slice(0, 3))).toEqual(hexToRgb(style.colors.accommodation).map(Math.fround));
    });

    it('turns lift stations without footprint into boxes along the lift', () => {
        const position = { lon: 9.885, lat: 47.3 };
        const station = (bearingDeg: number): SolidMesh =>
            buildBuildingBlocks([{ id: 'node/1', category: 'lift-station', shape: { type: 'point', position, bearingDeg } }], model, style);
        const extent = (mesh: SolidMesh, axis: 0 | 2): number => {
            const values = Array.from(mesh.positions.filter((_, i) => i % 3 === axis));
            return Math.max(...values) - Math.min(...values);
        };

        const north = station(0);
        const east = station(90);

        expect(extent(north, 0)).toBeCloseTo(style.liftStation.width, 3);
        expect(extent(north, 2)).toBeCloseTo(style.liftStation.length, 3);
        expect(extent(east, 0)).toBeCloseTo(style.liftStation.length, 3);
        expect(extent(east, 2)).toBeCloseTo(style.liftStation.width, 3);
        expectOutwardFacing(east);
    });

    it('raises lift stations 10 % above the lift cables above their highest ground point', () => {
        const ring = rectangle();
        const ground = ring.map((p) => {
            const { x, z } = projection.toLocal(p, 0);
            return terrainHeightAt(model, x, z);
        });
        const low = Math.min(...ground);
        const high = Math.max(...ground);
        const top = (category: Building['category'], cableHeight: number, height = 3): number =>
            Math.max(...ys(buildBuildingBlocks([footprint(ring, { category, height })], model, style, cableHeight)));

        expect(top('lift-station', 15)).toBeCloseTo(low + (high + 15 - low) * LIFT_STATION_HEIGHT_FACTOR, 3);
        expect(top('lift-station', 15, 40)).toBeCloseTo(low + 40 * LIFT_STATION_HEIGHT_FACTOR, 3);
        expect(top('hut', 15, 40)).toBeCloseTo(low + 40, 3);
        expect(top('hut', 15)).toBeLessThan(high + 15);
    });

    it('skips buildings not entirely on the terrain', () => {
        const mesh = buildBuildingBlocks([footprint(rectangle(bbox.maxLon - 0.0001))], model, style);

        expect(mesh.positions).toHaveLength(0);
    });
});

describe('buildLiftStationOutlines (FR-FEAT-008)', () => {
    it('outlines lift stations only: the roof ring and the corners, a little outside the block', () => {
        const station = footprint(rectangle(), { category: 'lift-station' });
        const hut = footprint(rectangle(9.89), { id: 'way/2' });

        const [outline, ...others] = buildLiftStationOutlines([station, hut], model, style);

        expect(others).toEqual([]);
        const ring = rectangle()
            .slice(0, 4)
            .map((p) => projection.toLocal(p, 0));
        expect(outline!.footprint).toHaveLength(4);
        expect(outline!.center.x).toBeCloseTo(ring.reduce((sum, p) => sum + p.x, 0) / 4);
        const [roof, ...corners] = outline!.edges;
        expect(roof).toHaveLength(5);
        expect(corners).toHaveLength(4);
        // the block's roof lies below the outline's
        const blockTop = Math.max(
            ...triangles(buildBuildingBlocks([station], model, style))
                .flat()
                .map((v) => v[1])
        );
        expect(roof![0]!.y).toBeGreaterThan(blockTop);
        for (const [foot, top] of corners as [{ x: number; y: number; z: number }, { y: number }][]) {
            expect(foot.y).toBeCloseTo(terrainHeightAt(model, foot.x, foot.z));
            expect(top.y).toBe(roof![0]!.y);
        }
    });
});
