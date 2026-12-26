import { describe, expect, it } from 'vitest';
import { LocalProjection } from '@/domain/geometry/local-projection';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { buildStreamLines, buildWater } from '@/domain/map-features/water-surfaces';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import type { DrapedSurface } from '@/domain/terrain/draped-surface';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainMesh } from '@/domain/terrain/terrain-mesh';
import { buildTerrainModel, simplifyTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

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
const paint = {
    areaColor: 0x5f9fd6,
    waterways: { river: { color: 0x5f9fd6, width: 12 }, stream: { color: 0x5f9fd6, width: 3 } },
    offset: 0.5,
};

const square = (minLon: number, minLat: number, maxLon: number, maxLat: number): GeoPoint[] => [
    { lon: minLon, lat: minLat },
    { lon: maxLon, lat: minLat },
    { lon: maxLon, lat: maxLat },
    { lon: minLon, lat: maxLat },
];

/** Sum of the triangle areas projected onto the x/z plane. */
function projectedArea({ positions, indices }: DrapedSurface): number {
    const x = (k: number): number => positions[indices[k]! * 3]!;
    const z = (k: number): number => positions[indices[k]! * 3 + 2]!;
    let sum = 0;
    for (let k = 0; k < indices.length; k += 3) {
        sum += Math.abs((x(k + 1) - x(k)) * (z(k + 2) - z(k)) - (z(k + 1) - z(k)) * (x(k + 2) - x(k))) / 2;
    }
    return sum;
}

function localArea(ring: GeoPoint[]): number {
    const points = ring.map((p) => projection.toLocal(p, 0));
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
        const a = points[i]!;
        const b = points[(i + 1) % points.length]!;
        sum += a.x * b.z - b.x * a.z;
    }
    return Math.abs(sum) / 2;
}

/** Largest distance of a surface point from the terrain plus `offset`. */
function drapeError(surface: DrapedSurface, terrain = model, offset = 0.5): number {
    let worst = 0;
    for (let i = 0; i < surface.positions.length; i += 3) {
        const [x, y, z] = [surface.positions[i]!, surface.positions[i + 1]!, surface.positions[i + 2]!];
        worst = Math.max(worst, Math.abs(y - terrainHeightAt(terrain, x, z) - offset));
    }
    return worst;
}

describe('buildWater', () => {
    it('fills water areas with their real shape, opaque in the water colour, draped on the terrain', () => {
        const lake = square(9.86, 47.28, 9.9, 47.32);
        const features: LandCoverFeature[] = [{ id: 'w', type: 'area', kind: 'water', rings: [lake] }];

        const water = buildWater(features, model, paint);

        expect(water.opacity).toBe(1);
        expect(projectedArea(water)).toBeCloseTo(localArea(lake), -1);
        expect(drapeError(water)).toBeLessThan(1e-3);
        expect(Array.from(water.colors.slice(0, 3))).toEqual([0x5f / 255, 0x9f / 255, 0xd6 / 255].map(Math.fround));
    });

    it('leaves holes of water areas open and ignores other land cover', () => {
        const outer = square(9.86, 47.28, 9.9, 47.32);
        const island = square(9.87, 47.29, 9.89, 47.31);
        const features: LandCoverFeature[] = [
            { id: 'w', type: 'area', kind: 'water', rings: [outer, island] },
            { id: 'f', type: 'area', kind: 'forest', rings: [square(9.84, 47.26, 9.93, 47.35)] },
        ];

        const water = buildWater(features, model, paint);

        expect(projectedArea(water)).toBeCloseTo(localArea(outer) - localArea(island), -1);
    });

    it('draws rivers and streams as bands of their width', () => {
        const line: GeoPoint[] = [
            { lon: 9.86, lat: 47.3 },
            { lon: 9.9, lat: 47.3 },
        ];
        const lengthM = projection.toLocal(line[1]!, 0).x - projection.toLocal(line[0]!, 0).x;

        const river = buildWater([{ id: 'r', type: 'line', kind: 'river', line }], model, paint);
        const stream = buildWater([{ id: 's', type: 'line', kind: 'stream', line }], model, paint);

        // the band has round ends of half its width
        expect(projectedArea(river)).toBeGreaterThan(lengthM * 12 * 0.99);
        expect(projectedArea(river)).toBeLessThan(lengthM * 12 + Math.PI * 36 + 1);
        expect(projectedArea(stream)).toBeGreaterThan(lengthM * 3 * 0.99);
        expect(projectedArea(stream)).toBeLessThan(lengthM * 3 + Math.PI * 2.25 + 1);
        expect(drapeError(river)).toBeLessThan(1e-3);
    });

    it('lies on the facets of the low-poly mesh (ADR-0023)', () => {
        const lowPoly = simplifyTerrainModel(model, buildTerrainMesh(grid.values, size, size, 50));
        const features: LandCoverFeature[] = [{ id: 'w', type: 'area', kind: 'water', rings: [square(9.86, 47.28, 9.9, 47.32)] }];

        expect(drapeError(buildWater(features, lowPoly, paint), lowPoly)).toBeLessThan(1e-3);
    });

    it('paints each kind in its own colour and leaves out waterways without paint', () => {
        const line: GeoPoint[] = [
            { lon: 9.86, lat: 47.3 },
            { lon: 9.9, lat: 47.3 },
        ];
        const features: LandCoverFeature[] = [
            { id: 'w', type: 'area', kind: 'water', rings: [square(9.86, 47.32, 9.9, 47.34)] },
            { id: 'r', type: 'line', kind: 'river', line },
            { id: 's', type: 'line', kind: 'stream', line },
        ];

        const water = buildWater(features, model, {
            areaColor: 0xbcd6e8,
            waterways: { river: { color: 0x336699, width: 12 } },
            offset: 0.5,
        });

        const colors = new Set<string>();
        for (let i = 0; i < water.colors.length; i += 3) colors.add(Array.from(water.colors.slice(i, i + 3)).join());
        const channels = (hex: number): string => [hex >> 16, (hex >> 8) & 0xff, hex & 0xff].map((c) => Math.fround(c / 255)).join();
        expect(colors).toEqual(new Set([channels(0xbcd6e8), channels(0x336699)]));
    });

    it('lays water areas over rivers: their triangles come first, since a surface draws each pixel once (FR-FEAT-009)', () => {
        const river: LandCoverFeature = {
            id: 'r',
            type: 'line',
            kind: 'river',
            line: [
                { lon: 9.86, lat: 47.3 },
                { lon: 9.9, lat: 47.3 },
            ],
        };
        const lake: LandCoverFeature = { id: 'w', type: 'area', kind: 'water', rings: [square(9.87, 47.29, 9.89, 47.31)] };
        const twoColors = { ...paint, areaColor: 0xbcd6e8 };
        const lakeOnly = buildWater([lake], model, twoColors);

        for (const features of [
            [river, lake],
            [lake, river],
        ]) {
            const water = buildWater(features, model, twoColors);
            const lakeRed = Math.fround(0xbc / 255);
            const isLake = Array.from(water.indices, (index) => water.colors[3 * index] === lakeRed);
            expect(isLake.lastIndexOf(true)).toBe(lakeOnly.indices.length - 1);
            expect(isLake.indexOf(false)).toBe(lakeOnly.indices.length);
        }
    });
});

describe('buildStreamLines', () => {
    const style = { color: 0x5f9fd6, width: 1.5, opacity: 0.6, maxViewDistance: 3000, channelDepth: 0, offset: 0.5 };
    const stream: LandCoverFeature = {
        id: 's',
        type: 'line',
        kind: 'stream',
        line: [
            { lon: 9.86, lat: 47.3 },
            { lon: 9.9, lat: 47.3 },
        ],
    };
    /** West and east end of every drawn segment, as longitudes. */
    const drawnSpans = (features: LandCoverFeature[]): [number, number][] => {
        const { positions } = buildStreamLines(features, model, style);
        const metresPerDegree = projection.toLocal({ lon: model.origin.lon + 1, lat: model.origin.lat }, 0).x;
        const lon = (x: number): number => model.origin.lon + x / metresPerDegree;
        return Array.from({ length: positions.length / 6 }, (_, i) => [lon(positions[6 * i]!), lon(positions[6 * i + 3]!)]);
    };

    it('leaves out the part of a stream inside a water area, but not on its islands (FR-FEAT-009)', () => {
        const lake = square(9.87, 47.29, 9.89, 47.31);
        const island = square(9.878, 47.298, 9.882, 47.302);

        const spans = drawnSpans([stream, { id: 'w', type: 'area', kind: 'water', rings: [lake, island] }]);

        const covers = (lon: number): boolean => spans.some(([west, east]) => west <= lon && lon <= east);
        expect([9.865, 9.8699, 9.88, 9.8901, 9.895].map(covers)).toEqual([true, true, true, true, true]);
        expect([9.8701, 9.875, 9.885, 9.8899].map(covers)).toEqual([false, false, false, false]);
    });

    it('draws streams through other land cover', () => {
        const forest: LandCoverFeature = { id: 'f', type: 'area', kind: 'forest', rings: [square(9.87, 47.29, 9.89, 47.31)] };

        expect(drawnSpans([stream, forest])).toEqual(drawnSpans([stream]));
    });

    it('draws only streams as lines of constant width, sampled at the terrain spacing and lifted by the offset', () => {
        const line: GeoPoint[] = [
            { lon: 9.86, lat: 47.3 },
            { lon: 9.9, lat: 47.3 },
        ];
        const features: LandCoverFeature[] = [
            { id: 's', type: 'line', kind: 'stream', line },
            { id: 'r', type: 'line', kind: 'river', line },
        ];

        const streams = buildStreamLines(features, model, {
            color: 0x5f9fd6,
            width: 1.5,
            opacity: 0.6,
            maxViewDistance: 3000,
            channelDepth: 0,
            offset: 0.5,
        });

        expect([streams.width, streams.opacity, streams.maxViewDistance]).toEqual([1.5, 0.6, 3000]);
        // one line of ≈ 3 km over cells of ≈ 1 km: sampled in several segments, the river left out
        expect(streams.positions.length / 6).toBeGreaterThan(2);
        for (let i = 0; i < streams.positions.length; i += 3) {
            const [x, y, z] = [streams.positions[i]!, streams.positions[i + 1]!, streams.positions[i + 2]!];
            expect(y - terrainHeightAt(model, x, z)).toBeCloseTo(0.5, 3);
        }
        const lengthM = projection.toLocal(line[1]!, 0).x - projection.toLocal(line[0]!, 0).x;
        expect(streams.positions[streams.positions.length - 3]! - streams.positions[0]!).toBeCloseTo(lengthM, 0);
    });
});
