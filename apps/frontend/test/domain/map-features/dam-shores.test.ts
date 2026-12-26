import { describe, expect, it } from 'vitest';
import type { Dam } from '@/domain/map-data/dam';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { damShoreGround } from '@/domain/map-features/dam-shores';
import { clearDamGround } from '@/domain/map-features/dam-walls';
import { buildWater, damShores } from '@/domain/map-features/water-surfaces';
import type { ElevationGrid, GeoPoint } from '@/domain/shared/geo';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel, terrainHeightAt } from '@/domain/terrain/terrain-model';

const style = DEFAULT_RENDERING_STYLE.dams;
const LAKE_M = 1650;
const VALLEY_M = 1600;
const COUNT = 41;
const CELL_M = 20;
const metre = 1 / 111_195;
const lonMetre = metre / Math.cos((47.3 * Math.PI) / 180);
/** Metres east and south of 9.86/47.3. */
const at = (x: number, z: number): GeoPoint => ({ lon: 9.86 + x * lonMetre, lat: 47.3 - z * metre });

/** A thin wall along z = -5 … 5 between a reservoir in the south and a valley, on samples 20 m apart. */
const dam: Dam = { id: 'way/1', ring: [at(-200, -5), at(0, -5), at(200, -5), at(200, 5), at(-200, 5)] };
const lake: LandCoverFeature = {
    id: 'way/2',
    type: 'area',
    kind: 'water',
    rings: [[at(-300, 10), at(300, 10), at(300, 300), at(-300, 300), at(-300, 10)]],
};

function terrain(): ReturnType<typeof buildTerrainModel> {
    const half = (COUNT * CELL_M) / 2;
    const values = Float32Array.from({ length: COUNT * COUNT }, (_, i) => {
        const z = (Math.floor(i / COUNT) + 0.5) * CELL_M - half;
        return Math.abs(z) < 1 ? LAKE_M + 5 : z > 0 ? LAKE_M : VALLEY_M;
    });
    const [southWest, northEast] = [at(-half, half), at(half, -half)];
    const grid: ElevationGrid = {
        bbox: { minLon: southWest.lon, minLat: southWest.lat, maxLon: northEast.lon, maxLat: northEast.lat },
        width: COUNT,
        height: COUNT,
        values,
        minElevation: VALLEY_M,
        maxElevation: LAKE_M + 5,
    };
    const cleared = clearDamGround(grid, [dam], style)!;
    return buildTerrainModel(cleared.grid, new HypsometricPalette(), 1, cleared.depths);
}

describe('damShores (FR-FEAT-025)', () => {
    it('leads the water up to the wall where the terrain falls before it', () => {
        const model = terrain();
        expect(terrainHeightAt(model, 0, 6)).toBeLessThan(LAKE_M - 5);

        const shores = damShores([dam], [lake], model, style);

        expect(shores.length).toBeGreaterThan(0);
        expect(shores.every(({ isWater }) => isWater)).toBe(true);
        for (const { corners } of shores) {
            for (const { y } of corners) expect(Math.abs(y - LAKE_M)).toBeLessThan(0.5);
            expect(corners[0].z).toBeCloseTo(5, 0);
            expect(corners[3].z).toBeGreaterThan(corners[0].z);
        }
        expect(damShoreGround(shores)).toHaveLength(0);
        const paint = { areaColor: DEFAULT_RENDERING_STYLE.water.lakeColor, waterways: {}, offset: 1 };
        const extra = buildWater([lake], model, paint, shores).indices.length - buildWater([lake], model, paint).indices.length;
        expect(extra).toBe(shores.length * 6);
    });

    it('is ground where no water borders on the wall', () => {
        const shores = damShores([dam], [], terrain(), style);

        expect(shores.some(({ isWater }) => isWater)).toBe(false);
        expect(damShoreGround(shores)).toHaveLength(shores.length * 18);
    });

    it('is empty without dams', () => {
        expect(damShores([], [lake], terrain(), style)).toEqual([]);
    });
});
