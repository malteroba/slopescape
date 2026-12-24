import { describe, expect, it } from 'vitest';
import { RestaurantLayer } from '@/application/layers/restaurant-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeBuildingRepository, FakePoiRepository, fakeRegionData } from '~/fakes/fake-ports';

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

describe('RestaurantLayer (FR-FEAT-008)', () => {
    it('loads the restaurants of the region as targets only', async () => {
        const pois = new FakePoiRepository();
        pois.result = {
            attribution: '© OpenStreetMap contributors',
            pois: [
                { id: 'node/1', category: 'gastronomy', kind: 'restaurant', position: { lon: 9.885, lat: 47.3 }, name: 'Uga Alp' },
                { id: 'node/2', category: 'transport', kind: 'parking', position: { lon: 9.886, lat: 47.3 } },
            ],
        };

        const loaded = await new RestaurantLayer().load(fakeRegionData({ bbox }, { pois }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(pois.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.targets.map((target) => target.info.title)).toEqual(['Uga Alp']);
        expect(geometry.lines).toEqual([]);
        expect(geometry.solids).toEqual([]);
    });

    it('still loads when the buildings fail', async () => {
        const buildings = new FakeBuildingRepository();
        buildings.failWith = new Error('down');
        const pois = new FakePoiRepository();
        pois.result = {
            attribution: 'osm',
            pois: [{ id: 'node/1', category: 'gastronomy', kind: 'bar', position: { lon: 9.885, lat: 47.3 } }],
        };

        const loaded = await new RestaurantLayer().load(fakeRegionData({ bbox }, { pois, buildings }));

        expect(buildLayerGeometry(loaded.build, model).targets).toHaveLength(1);
    });

    it('shows pins and hovers only while the restaurants label category is shown', async () => {
        const pois = new FakePoiRepository();
        pois.result = {
            attribution: 'osm',
            pois: [{ id: 'node/1', category: 'gastronomy', kind: 'bar', position: { lon: 9.885, lat: 47.3 } }],
        };
        const data = fakeRegionData({ bbox }, { pois });

        const shown = await new RestaurantLayer(undefined, () => new Set(['restaurants'] as const)).load(data);
        const hidden = await new RestaurantLayer(undefined, () => new Set(['peaks'] as const)).load(data);

        expect(buildLayerGeometry(shown.build, model).labels).toHaveLength(1);
        expect(buildLayerGeometry(hidden.build, model).labels).toEqual([]);
        expect(buildLayerGeometry(hidden.build, model).targets).toEqual([]);
    });
});
