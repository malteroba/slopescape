import { describe, expect, it } from 'vitest';
import { AvalancheBarrierLayer } from '@/application/layers/avalanche-barrier-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeAvalancheBarrierRepository, fakeRegionData } from '~/fakes/fake-ports';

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

describe('AvalancheBarrierLayer', () => {
    it('loads the avalanche barriers of the region and builds them as small-object tiles', async () => {
        const repository = new FakeAvalancheBarrierRepository();
        repository.result = {
            attribution: '© OpenStreetMap contributors',
            barriers: [
                {
                    id: 'way/1',
                    line: [
                        { lon: 9.885, lat: 47.3 },
                        { lon: 9.886, lat: 47.3 },
                    ],
                },
            ],
        };

        const loaded = await new AvalancheBarrierLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { avalancheBarriers: repository }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(repository.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.lines).toEqual([]);
        expect(geometry.surfaces).toEqual([]);
        expect(geometry.solids).toEqual([]);
        expect(geometry.smallObjects.length).toBeGreaterThan(0);
        expect(geometry.smallObjects.every((tile) => tile.mesh.positions.length > 0)).toBe(true);
    });
});
