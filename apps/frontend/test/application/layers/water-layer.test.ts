import { describe, expect, it } from 'vitest';
import { StreamLayer } from '@/application/layers/stream-layer';
import { WaterLayer } from '@/application/layers/water-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeLandCoverRepository, fakeRegionData } from '~/fakes/fake-ports';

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

describe('WaterLayer', () => {
    it('builds water areas and rivers as one surface, without streams and the other land cover', async () => {
        const landCover = new FakeLandCoverRepository();
        const ring = [
            { lon: 9.88, lat: 47.3 },
            { lon: 9.89, lat: 47.3 },
            { lon: 9.89, lat: 47.31 },
        ];
        landCover.result = {
            attribution: '© OpenStreetMap contributors',
            features: [
                { id: 'way/1', type: 'area', kind: 'water', rings: [ring] },
                { id: 'way/2', type: 'area', kind: 'forest', rings: [ring] },
                { id: 'way/3', type: 'line', kind: 'river', line: ring },
                { id: 'way/4', type: 'line', kind: 'stream', line: ring },
            ],
        };

        const loaded = await new WaterLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { landCover }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(loaded.build).toMatchObject({ kind: 'water', landCover: [{ id: 'way/1' }, { id: 'way/3' }] });
        expect(geometry.surfaces).toHaveLength(1);
        expect(geometry.surfaces[0]!.positions.length).toBeGreaterThan(0);
        expect(geometry.solids).toEqual([]);
    });
});

describe('StreamLayer', () => {
    it('builds only the streams, with the water areas that cover them', async () => {
        const landCover = new FakeLandCoverRepository();
        const line = [
            { lon: 9.88, lat: 47.3 },
            { lon: 9.89, lat: 47.3 },
        ];
        const lake = [
            { lon: 9.884, lat: 47.29 },
            { lon: 9.886, lat: 47.29 },
            { lon: 9.885, lat: 47.31 },
        ];
        landCover.result = {
            attribution: '© OpenStreetMap contributors',
            features: [
                { id: 'way/1', type: 'line', kind: 'river', line },
                { id: 'way/2', type: 'line', kind: 'stream', line },
                { id: 'way/3', type: 'area', kind: 'water', rings: [lake] },
                { id: 'way/4', type: 'area', kind: 'forest', rings: [lake] },
            ],
        };

        const loaded = await new StreamLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { landCover }));

        expect(loaded.build).toMatchObject({ kind: 'streams', landCover: [{ id: 'way/2' }, { id: 'way/3' }] });
        const geometry = buildLayerGeometry(loaded.build, model);
        expect(geometry.surfaces).toEqual([]);
        expect(geometry.lines[0]!.positions.length).toBeGreaterThan(0);
    });
});
