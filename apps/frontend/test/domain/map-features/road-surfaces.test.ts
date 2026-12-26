import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import { pointInRing } from '@/domain/geometry/polygon-2d';
import type { Road } from '@/domain/map-data/road';
import { buildRoads } from '@/domain/map-features/road-surfaces';
import type { ElevationGrid } from '@/domain/shared/geo';
import type { Point2 } from '@/domain/shared/point';
import type { RoadStyle } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const size = 9;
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
const style: RoadStyle = {
    color: 0x6f7378,
    widths: { motorway: 20, trunk: 14, primary: 10, secondary: 8, tertiary: 6, residential: 5, unclassified: 5, service: 3.5 },
    offset: 0.75,
    minTunnelLength: 30,
    minBridgeHeight: 3,
    tunnelDashM: 15,
    tunnelLineWidth: 3,
    tunnelMaxViewDistance: 5000,
    structureColor: 0xa9adb2,
    structureSnowCover: 0.6,
};
const road = (roadClass: Road['roadClass']): Road => ({
    id: 'way/1',
    roadClass,
    line: [
        { lon: 9.86, lat: 47.3 },
        { lon: 9.9, lat: 47.3 },
    ],
});

/** Sum of the triangle areas projected onto the x/z plane. */
function projectedArea(roads: Road[]): number {
    const { positions, indices } = buildRoads(roads, model, style);
    const x = (k: number): number => positions[indices[k]! * 3]!;
    const z = (k: number): number => positions[indices[k]! * 3 + 2]!;
    let sum = 0;
    for (let k = 0; k < indices.length; k += 3) {
        sum += Math.abs((x(k + 1) - x(k)) * (z(k + 2) - z(k)) - (z(k + 1) - z(k)) * (x(k + 2) - x(k))) / 2;
    }
    return sum;
}

describe('buildRoads (FR-FEAT-014)', () => {
    const lengthM = projection.toLocal({ lon: 9.9, lat: 47.3 }, 0).x - projection.toLocal({ lon: 9.86, lat: 47.3 }, 0).x;

    it('draws a road as a band of its class width, with round ends', () => {
        for (const roadClass of ['primary', 'tertiary'] as const) {
            const width = style.widths[roadClass];
            const expected = lengthM * width + Math.PI * (width / 2) ** 2;
            expect(projectedArea([road(roadClass)]) / expected).toBeCloseTo(1, 2);
        }
    });

    it('drapes the band on the terrain at the offset, in the road colour', () => {
        const { positions, colors } = buildRoads([road('secondary')], model, style);
        for (let i = 0; i < positions.length; i += 3) {
            expect(positions[i + 1]! - terrainHeightAt(model, positions[i]!, positions[i + 2]!)).toBeCloseTo(0.75, 3);
        }
        expect(Array.from(colors.subarray(0, 3)).map((c) => Math.round(c * 255))).toEqual([0x6f, 0x73, 0x78]);
    });

    /** Whether the roads cover the point `x`/`z` metres east/south of `node`. */
    const covers = (roads: Road[], x: number, z: number): boolean => {
        const { positions, indices } = buildRoads(roads, model, style);
        const centre = projection.toLocal(node, 0);
        const p = { x: centre.x + x, z: centre.z + z };
        const corner = (k: number): Point2 => ({ x: positions[indices[k]! * 3]!, z: positions[indices[k]! * 3 + 2]! });
        for (let k = 0; k < indices.length; k += 3) if (pointInRing(p, [corner(k), corner(k + 1), corner(k + 2)])) return true;
        return false;
    };
    const node = { lon: 9.88, lat: 47.3 };
    const west: Road = { id: 'way/1', roadClass: 'primary', line: [{ lon: 9.879, lat: 47.3 }, node] };
    const southEast: Road = { id: 'way/2', roadClass: 'primary', line: [node, { lon: 9.881, lat: 47.2995 }] };

    it('closes the outer side of a bend where OSM splits the road into two ways', () => {
        expect(covers([west, southEast], 1, -4)).toBe(true);
        // whatever the directions of the ways
        expect(covers([west, { ...southEast, line: [...southEast.line].reverse() }], 1, -4)).toBe(true);
        // and between roads of different width
        expect(covers([west, { ...southEast, roadClass: 'secondary' }], 1, -4)).toBe(true);
    });

    it('keeps the flat end of a road that no other one continues', () => {
        expect(covers([west], 1, 0)).toBe(false);
    });

    it('keeps the flat ends of roads side by side that end at the same point, e.g. at a tunnel portal', () => {
        const beside: Road = { id: 'way/3', roadClass: 'primary', line: [{ lon: 9.879, lat: 47.30005 }, node] };
        expect(covers([west, beside], 2, 0)).toBe(false);
    });
});
