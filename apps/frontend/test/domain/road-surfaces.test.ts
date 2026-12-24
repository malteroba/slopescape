import { describe, expect, it } from 'vitest';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { LocalProjection } from '@/domain/local-projection';
import type { RoadStyle } from '@/domain/rendering-style';
import type { Road } from '@/domain/road';
import { buildRoads } from '@/domain/road-surfaces';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain-model';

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
});
