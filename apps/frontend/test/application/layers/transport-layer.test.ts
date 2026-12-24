import { describe, expect, it } from 'vitest';
import { TransportLayer } from '@/application/layers/transport-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { LabelCategory } from '@/domain/map-data/label-category';
import type { Pois } from '@/domain/map-data/poi';
import type { ElevationGrid } from '@/domain/shared/geo';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import {
    FakeBuildingRepository,
    FakeBusRouteRepository,
    FakePoiRepository,
    FakeRoadRepository,
    FakeSkiFeatureRepository,
    fakeRegionData,
} from '~/fakes/fake-ports';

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

const poiResult: Pois = {
    attribution: '© OpenStreetMap contributors',
    pois: [
        { id: 'node/1', category: 'gastronomy', kind: 'restaurant', position: { lon: 9.885, lat: 47.3 }, name: 'Uga Alp' },
        { id: 'node/2', category: 'transport', kind: 'bus_stop', position: { lon: 9.886, lat: 47.3 }, name: 'Uga-Lift' },
        { id: 'node/3', category: 'transport', kind: 'parking', position: { lon: 9.887, lat: 47.3 } },
        { id: 'node/4', category: 'transport', kind: 'fuel', position: { lon: 9.888, lat: 47.3 } },
    ],
};

describe('TransportLayer (FR-FEAT-008)', () => {
    it('loads bus stops and parking lots of the region with their pins when shown, not restaurants or fuel stations', async () => {
        const pois = new FakePoiRepository();
        pois.result = poiResult;

        const shown = (): ReadonlySet<LabelCategory> => new Set(['public-transport', 'parking']);
        const loaded = await new TransportLayer(undefined, shown).load(fakeRegionData({ bbox }, { pois }));
        const geometry = buildLayerGeometry(loaded.build, model);

        expect(pois.requests).toEqual([bbox]);
        expect(loaded.attribution).toBe('© OpenStreetMap contributors');
        expect(geometry.targets.map((target) => target.info.title)).toEqual(['Uga-Lift', 'Parking']);
        expect(geometry.labels.map((label) => label.icon)).toEqual(['bus', 'parking']);
    });

    it('shows and hovers the shown label categories only, and still loads when the buildings fail', async () => {
        const buildings = new FakeBuildingRepository();
        buildings.failWith = new Error('down');
        const pois = new FakePoiRepository();
        pois.result = poiResult;
        const data = fakeRegionData({ bbox }, { pois, buildings });

        const parking = await new TransportLayer(undefined, () => new Set(['parking'] as const)).load(data);
        const none = await new TransportLayer(undefined, () => new Set(['peaks'] as const)).load(data);

        expect(buildLayerGeometry(parking.build, model).labels.map((label) => label.icon)).toEqual(['parking']);
        expect(buildLayerGeometry(none.build, model).labels).toEqual([]);
        expect(buildLayerGeometry(parking.build, model).targets.map((target) => target.info.title)).toEqual(['Parking']);
        expect(buildLayerGeometry(none.build, model).targets).toEqual([]);
        // off by default
        expect(buildLayerGeometry((await new TransportLayer().load(data)).build, model).labels).toEqual([]);
    });

    it('leaves out parking lots away from roads or lifts', async () => {
        const pois = new FakePoiRepository();
        pois.result = poiResult;
        const roads = new FakeRoadRepository();
        // the road runs past the bus stop, about 75 m from the parking lot
        roads.result = {
            attribution: 'osm',
            tunnels: [],
            roads: [
                {
                    id: 'way/1',
                    roadClass: 'service',
                    line: [
                        { lon: 9.88, lat: 47.3007 },
                        { lon: 9.89, lat: 47.3007 },
                    ],
                },
            ],
        };
        const skiFeatures = new FakeSkiFeatureRepository();
        skiFeatures.result = {
            attribution: 'osd',
            features: [
                {
                    kind: 'lift',
                    lines: [
                        [
                            { lon: 9.886, lat: 47.3 },
                            { lon: 9.886, lat: 47.31 },
                        ],
                    ],
                },
            ],
        };

        const loaded = await new TransportLayer(undefined, () => new Set(['public-transport', 'parking'] as const)).load(
            fakeRegionData({ bbox, skiAreaId: 'a' }, { pois, roads, skiFeatures })
        );

        expect(buildLayerGeometry(loaded.build, model).targets.map((target) => target.info.title)).toEqual(['Uga-Lift']);
    });

    it('lists the lines of the bus routes at the stops, loading them only when the stops are shown (FR-FEAT-020)', async () => {
        const pois = new FakePoiRepository();
        pois.result = poiResult;
        const busRoutes = new FakeBusRouteRepository();
        busRoutes.result = {
            attribution: 'osm',
            routes: [
                { id: 'relation/1', ref: '40', to: 'Bezau', stops: [{ id: 'node/2', position: { lon: 9.886, lat: 47.3 } }], lines: [] },
            ],
        };

        const parking = await new TransportLayer(undefined, () => new Set(['parking'] as const)).load(
            fakeRegionData({ bbox }, { pois, busRoutes })
        );
        const loaded = await new TransportLayer(undefined, () => new Set(['public-transport'] as const)).load(
            fakeRegionData({ bbox }, { pois, busRoutes })
        );

        expect(buildLayerGeometry(parking.build, model).targets).toHaveLength(1);
        expect(busRoutes.requests).toEqual([bbox]);
        expect(buildLayerGeometry(loaded.build, model).targets[0]!.info.subtitle).toBe('Bus stop · Lines 40');
    });

    it('shows the stops without their routes when these fail to load', async () => {
        const pois = new FakePoiRepository();
        pois.result = poiResult;
        const busRoutes = new FakeBusRouteRepository();
        busRoutes.failWith = new Error('down');

        const loaded = await new TransportLayer(undefined, () => new Set(['public-transport'] as const)).load(
            fakeRegionData({ bbox }, { pois, busRoutes })
        );

        expect(buildLayerGeometry(loaded.build, model).targets.map((target) => target.info.title)).toEqual(['Uga-Lift']);
    });
});
