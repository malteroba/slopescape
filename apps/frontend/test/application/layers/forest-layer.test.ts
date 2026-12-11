import { describe, expect, it } from 'vitest';
import { ForestLayer } from '@/application/layers/forest-layer';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain-model';
import { FakeBuildingRepository, FakeLandCoverRepository, FakeSkiFeatureRepository } from '~/fakes/fake-ports';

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

function repositories(): { landCover: FakeLandCoverRepository; skiFeatures: FakeSkiFeatureRepository; buildings: FakeBuildingRepository } {
    const landCover = new FakeLandCoverRepository();
    landCover.result = {
        attribution: '© OpenStreetMap contributors',
        features: [
            {
                id: 'way/1',
                type: 'area',
                kind: 'forest',
                rings: [
                    [
                        { lon: 9.88, lat: 47.3 },
                        { lon: 9.89, lat: 47.3 },
                        { lon: 9.89, lat: 47.31 },
                        { lon: 9.88, lat: 47.3 },
                    ],
                ],
            },
        ],
    };
    return { landCover, skiFeatures: new FakeSkiFeatureRepository(), buildings: new FakeBuildingRepository() };
}

describe('ForestLayer', () => {
    it('loads land cover and clearings of the region and builds the forest as one solid', async () => {
        const { landCover, skiFeatures, buildings } = repositories();

        const loaded = await new ForestLayer(landCover, skiFeatures, buildings).load({ bbox, skiAreaId: 'x' });
        const geometry = loaded.build(model);

        expect(landCover.requests).toEqual([bbox]);
        expect(skiFeatures.requests).toEqual(['x']);
        expect(buildings.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.solids).toHaveLength(1);
        expect(geometry.solids[0]!.positions.length).toBeGreaterThan(0);
    });

    it('shows the forest uncut when the clearings are unavailable', async () => {
        const { landCover, skiFeatures, buildings } = repositories();
        skiFeatures.failWith = new Error('down');
        buildings.failWith = new Error('down');

        const loaded = await new ForestLayer(landCover, skiFeatures, buildings).load({ bbox, skiAreaId: 'x' });

        expect(loaded.build(model).solids[0]!.positions.length).toBeGreaterThan(0);
    });

    it('requests no ski features for regions without a ski area', async () => {
        const { landCover, skiFeatures, buildings } = repositories();

        await new ForestLayer(landCover, skiFeatures, buildings).load({ bbox });

        expect(skiFeatures.requests).toEqual([]);
    });

    it('fails without land cover', async () => {
        const { landCover, skiFeatures, buildings } = repositories();
        landCover.failWith = new Error('Overpass down');

        await expect(new ForestLayer(landCover, skiFeatures, buildings).load({ bbox })).rejects.toThrow('Overpass down');
    });
});
