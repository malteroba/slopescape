import { describe, expect, it } from 'vitest';
import type { Building } from '@/domain/map-data/building';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import type { Road } from '@/domain/map-data/road';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import {
    FakeBuildingRepository,
    FakeLandCoverRepository,
    FakeRoadRepository,
    FakeSkiFeatureRepository,
    fakeRegionData,
} from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const lift: SkiFeature = { kind: 'lift', lines: [[{ lon: 9.86, lat: 47.27 }]] };
const hut: Building = { id: 'way/1', category: 'hut', shape: { type: 'point', position: { lon: 9.87, lat: 47.28 } } };
const road: Road = { id: 'way/2', roadClass: 'primary', line: [{ lon: 9.86, lat: 47.27 }] };
const river: LandCoverFeature = { id: 'way/3', type: 'line', kind: 'river', line: [{ lon: 9.86, lat: 47.27 }] };
const stream: LandCoverFeature = { id: 'way/5', type: 'line', kind: 'stream', line: [{ lon: 9.86, lat: 47.27 }] };
const scrub: LandCoverFeature = { id: 'way/4', type: 'area', kind: 'scrub', rings: [] };

interface Sources {
    landCover: FakeLandCoverRepository;
    skiFeatures: FakeSkiFeatureRepository;
    buildings: FakeBuildingRepository;
    roads: FakeRoadRepository;
}

function sources(): Sources {
    const skiFeatures = new FakeSkiFeatureRepository();
    skiFeatures.result = { features: [lift], attribution: 'ski data' };
    const buildings = new FakeBuildingRepository();
    buildings.result = { buildings: [hut], attribution: 'building data' };
    const roads = new FakeRoadRepository();
    // the forest above a tunnel stays closed (FR-FEAT-022): only `roads` may show up in the clearings
    roads.result = { roads: [road], tunnels: [{ ...road, id: 'way/tunnel' }], attribution: 'road data' };
    const landCover = new FakeLandCoverRepository();
    landCover.result = { features: [river, stream, scrub], attribution: 'land cover data' };
    return { landCover, skiFeatures, buildings, roads };
}

describe('RegionData (ADR-0021)', () => {
    it('loads each resource once, on first use', async () => {
        const repositories = sources();
        const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, repositories);

        expect(repositories.landCover.requests).toEqual([]);
        await Promise.all([data.landCover(), data.landCover(), data.skiFeatures(), data.forestClearings()]);
        await data.forestClearings();

        expect(repositories.landCover.requests).toEqual([bbox]);
        expect(repositories.skiFeatures.requests).toEqual(['osm-relation-1']);
        expect(repositories.buildings.requests).toEqual([bbox]);
    });

    it('keeps a failed load failed for the selection', async () => {
        const repositories = sources();
        repositories.landCover.failWith = new Error('down');
        const data = fakeRegionData({ bbox }, repositories);

        await expect(data.landCover()).rejects.toThrow('down');
        repositories.landCover.failWith = undefined;
        await expect(data.landCover()).rejects.toThrow('down');
        expect(repositories.landCover.requests).toHaveLength(1);
    });

    it('has no ski features for regions without a ski area', () => {
        const repositories = sources();

        expect(fakeRegionData({ bbox }, repositories).skiFeatures()).toBeUndefined();
        expect(repositories.skiFeatures.requests).toEqual([]);
    });

    describe('forestClearings', () => {
        it("are the ski area's lifts and runs and the region's buildings, roads and water", async () => {
            const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, sources());

            await expect(data.forestClearings()).resolves.toEqual({
                skiFeatures: [lift],
                buildings: [hut],
                roads: [road],
                water: [river],
            });
        });

        it('leave out what is missing or failed to load', async () => {
            const repositories = sources();
            repositories.buildings.failWith = new Error('down');
            repositories.roads.failWith = new Error('down');
            repositories.landCover.failWith = new Error('down');

            await expect(fakeRegionData({ bbox }, repositories).forestClearings()).resolves.toEqual({
                skiFeatures: [],
                buildings: [],
                roads: [],
                water: [],
            });
        });
    });
});
