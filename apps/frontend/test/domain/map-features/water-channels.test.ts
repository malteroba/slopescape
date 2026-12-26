import { describe, expect, it } from 'vitest';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { type WaterChannelStyle, carveWater } from '@/domain/map-features/water-channels';
import type { ElevationGrid } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { slopeDegrees } from '@/domain/style/slope';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainMeshFrom } from '@/domain/terrain/terrain-mesh';
import {
    buildTerrainModel,
    naturalElevationAt,
    simplifyTerrainModel,
    terrainHeightAt,
    terrainMeshInput,
} from '@/domain/terrain/terrain-model';

const size = 41;
/** Flat ground at 1000 m near the equator, one sample about every 10 m. */
const degrees = (size * 10) / 111_195;
const bbox = { minLon: 0, minLat: 0, maxLon: degrees, maxLat: degrees };
const grid: ElevationGrid = {
    bbox,
    width: size,
    height: size,
    values: new Float32Array(size * size).fill(1000),
    minElevation: 1000,
    maxElevation: 1000,
};
const style: WaterChannelStyle = {
    water: { ...DEFAULT_RENDERING_STYLE.water, riverWidth: 12, channelDepth: 3 },
    streams: { ...DEFAULT_RENDERING_STYLE.streams, channelDepth: 2 },
};
const middle = degrees / 2;
const line = (kind: 'river' | 'stream'): LandCoverFeature => ({
    id: kind,
    type: 'line',
    kind,
    line: [
        { lon: middle, lat: 0 },
        { lon: middle, lat: degrees },
    ],
});
const lake: LandCoverFeature = {
    id: 'lake',
    type: 'area',
    kind: 'water',
    rings: [
        [
            { lon: degrees * 0.25, lat: degrees * 0.25 },
            { lon: degrees * 0.75, lat: degrees * 0.25 },
            { lon: degrees * 0.75, lat: degrees * 0.75 },
            { lon: degrees * 0.25, lat: degrees * 0.75 },
        ],
    ],
};
/** The samples of the middle row from the middle column to the east. */
const eastwards = (values: Float32Array): number[] =>
    Array.from(values.slice(20 * size + 20, 20 * size + 25), (v) => Math.round(v * 10) / 10);

describe('carveWater (FR-TERRAIN-012)', () => {
    it('cuts a narrow channel under a stream and leaves the ground beside it', () => {
        const carved = carveWater(grid, [line('stream')], style)!;

        expect(eastwards(carved.grid.values)).toEqual([998, 1000, 1000, 1000, 1000]);
        expect(eastwards(carved.depths)).toEqual([2, 0, 0, 0, 0]);
        expect(carved.grid).toMatchObject({ minElevation: 998, maxElevation: 1000 });
        expect(grid.values[20 * size + 20]).toBe(1000);
    });

    it('cuts a deeper and wider channel under a river', () => {
        expect(eastwards(carveWater(grid, [line('river')], style)!.grid.values)).toEqual([997, 997, 1000, 1000, 1000]);
    });

    it('lowers lakes as a whole; a stream through one does not make it uneven', () => {
        const { values } = carveWater(grid, [line('stream'), lake], style)!.grid;

        expect(eastwards(values)).toEqual([997, 997, 997, 997, 997]);
        expect(values[20 * size + 35]).toBe(1000);
        expect(values[3 * size + 20]).toBe(998);
    });

    it('returns nothing without water or with depths of 0', () => {
        const dry = { water: { ...style.water, channelDepth: 0 }, streams: { ...style.streams, channelDepth: 0 } };
        const forest: LandCoverFeature = { ...lake, kind: 'forest' };

        expect(carveWater(grid, [forest], style)).toBeUndefined();
        expect(carveWater(grid, [lake, line('stream')], dry)).toBeUndefined();
    });

    it('stays in the low-poly mesh, although it is shallower than the error of the mesh', () => {
        const carved = carveWater(grid, [line('stream')], style)!;
        const full = buildTerrainModel(carved.grid, new HypsometricPalette(), 1, carved.depths);
        const model = simplifyTerrainModel(full, buildTerrainMeshFrom(terrainMeshInput(carved.grid.values, full, 4, carved.fine)));

        expect(terrainHeightAt(model, 0, 0)).toBeCloseTo(998, 0);
        expect(terrainHeightAt(model, 30, 0)).toBeCloseTo(1000, 0);
    });

    it('does not change what is measured on the terrain', () => {
        const carved = carveWater(grid, [line('river')], style)!;
        const model = buildTerrainModel(carved.grid, new HypsometricPalette(), 2, carved.depths);

        for (const x of [0, 4, 11, 17, 60]) expect(naturalElevationAt(model, x, 3)).toBeCloseTo(1000, 3);
        expect(Math.max(...slopeDegrees(model))).toBeCloseTo(0, 3);
    });
});
