import { describe, expect, it } from 'vitest';
import { LabelLayer } from '@/application/layers/label-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeLandmarkRepository, fakeRegionData } from '~/fakes/fake-ports';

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

function repository(): FakeLandmarkRepository {
    const result = new FakeLandmarkRepository();
    result.result = {
        attribution: '© OpenStreetMap contributors',
        peaks: [{ id: 'node/1', kind: 'peak', name: 'Mohnenfluh', elevationM: 1500, position: { lon: 9.9, lat: 47.3 } }],
        places: [{ id: 'node/2', kind: 'village', name: 'Damüls', position: { lon: 9.88, lat: 47.28 } }],
    };
    return result;
}

describe('LabelLayer (FR-FEAT-019)', () => {
    it('loads the landmarks of the region and builds flags for them', async () => {
        const loaded = await new LabelLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { landmarks: repository() }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.labels.map((label) => label.title)).toEqual(['Damüls', 'Mohnenfluh']);
    });

    it('builds only the shown categories', async () => {
        const loaded = await new LabelLayer(undefined, () => new Set(['peaks'])).load(
            fakeRegionData({ bbox, skiAreaId: 'x' }, { landmarks: repository() })
        );

        expect(buildLayerGeometry(loaded.build, model).labels.map((label) => label.title)).toEqual(['Mohnenfluh']);
    });
});
