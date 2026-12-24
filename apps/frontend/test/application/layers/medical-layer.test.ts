import { describe, expect, it } from 'vitest';
import { MedicalLayer } from '@/application/layers/medical-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { Pois } from '@/domain/map-data/poi';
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
const result: Pois = {
    attribution: '© OpenStreetMap contributors',
    pois: [
        { id: 'node/1', category: 'safety', kind: 'doctors', position: { lon: 9.885, lat: 47.3 }, name: 'Dr. Huber' },
        { id: 'node/2', category: 'gastronomy', kind: 'restaurant', position: { lon: 9.886, lat: 47.3 } },
    ],
};

describe('MedicalLayer (FR-FEAT-008)', () => {
    it('loads the medical places of the region as targets with pins while shown', async () => {
        const pois = new FakePoiRepository();
        pois.result = result;

        const loaded = await new MedicalLayer(undefined, () => new Set(['medical'] as const)).load(fakeRegionData({ bbox }, { pois }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(pois.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.targets.map((target) => target.info.title)).toEqual(['Dr. Huber']);
        expect(geometry.labels.map((label) => label.icon)).toEqual(['doctor']);
    });

    it('still loads when the buildings fail', async () => {
        const buildings = new FakeBuildingRepository();
        buildings.failWith = new Error('down');
        const pois = new FakePoiRepository();
        pois.result = result;

        const loaded = await new MedicalLayer(undefined, () => new Set(['medical'] as const)).load(
            fakeRegionData({ bbox }, { pois, buildings })
        );

        expect(buildLayerGeometry(loaded.build, model).targets).toHaveLength(1);
    });

    it('shows pins and hovers only while the medical label category is shown', async () => {
        const pois = new FakePoiRepository();
        pois.result = result;
        const data = fakeRegionData({ bbox }, { pois });

        // off by default
        const hidden = await new MedicalLayer().load(data);

        expect(buildLayerGeometry(hidden.build, model).labels).toEqual([]);
        expect(buildLayerGeometry(hidden.build, model).targets).toEqual([]);
    });
});
