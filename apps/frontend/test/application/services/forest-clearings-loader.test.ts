import { describe, expect, it } from 'vitest';
import { ForestClearingsLoader } from '@/application/services/forest-clearings-loader';
import type { Building } from '@/domain/building';
import type { SkiFeature } from '@/domain/ski-feature';
import { FakeBuildingRepository, FakeSkiFeatureRepository } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const lift: SkiFeature = { kind: 'lift', lines: [[{ lon: 9.86, lat: 47.27 }]] };
const hut: Building = { id: 'way/1', category: 'hut', shape: { type: 'point', position: { lon: 9.87, lat: 47.28 } } };

function setup(): { skiFeatures: FakeSkiFeatureRepository; buildings: FakeBuildingRepository; loader: ForestClearingsLoader } {
    const skiFeatures = new FakeSkiFeatureRepository();
    skiFeatures.result = { features: [lift], attribution: 'ski data' };
    const buildings = new FakeBuildingRepository();
    buildings.result = { buildings: [hut], attribution: 'building data' };
    return { skiFeatures, buildings, loader: new ForestClearingsLoader(skiFeatures, buildings) };
}

describe('ForestClearingsLoader', () => {
    it("loads the ski area's lifts and runs and the region's buildings", async () => {
        const { skiFeatures, buildings, loader } = setup();

        const clearings = await loader.load({ bbox, skiAreaId: 'osm-relation-1' });

        expect(clearings).toEqual({ skiFeatures: [lift], buildings: [hut] });
        expect(skiFeatures.requests).toEqual(['osm-relation-1']);
        expect(buildings.requests).toEqual([bbox]);
    });

    it('requests no ski features for regions without a ski area', async () => {
        const { skiFeatures, loader } = setup();

        const clearings = await loader.load({ bbox });

        expect(clearings.skiFeatures).toEqual([]);
        expect(skiFeatures.requests).toEqual([]);
    });

    it('leaves out what failed to load', async () => {
        const { skiFeatures, buildings, loader } = setup();
        skiFeatures.failWith = new Error('down');
        buildings.failWith = new Error('down');

        await expect(loader.load({ bbox, skiAreaId: 'osm-relation-1' })).resolves.toEqual({ skiFeatures: [], buildings: [] });
    });
});
