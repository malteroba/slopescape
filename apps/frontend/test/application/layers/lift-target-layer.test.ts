import { describe, expect, it } from 'vitest';
import { LiftTargetLayer } from '@/application/layers/lift-target-layer';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeBuildingRepository, FakeSkiFeatureRepository, fakeRegionData, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const line = [
    { lon: 9.86, lat: 47.3 },
    { lon: 9.9, lat: 47.31 },
];

describe('LiftTargetLayer (FR-FEAT-008)', () => {
    it('has nothing for regions without a ski area', () => {
        expect(new LiftTargetLayer().load(fakeRegionData({ bbox }))).toBeUndefined();
    });

    it('loads the lifts and the buildings; station pins only while the category is shown, and lifts without buildings', async () => {
        const skiFeatures = new FakeSkiFeatureRepository();
        skiFeatures.result = { ...skiFeatures.result, features: [{ kind: 'lift', liftType: 'gondola', lines: [line] }] };
        const buildings = new FakeBuildingRepository();
        buildings.result = {
            attribution: 'osm',
            buildings: [{ id: 'node/1', category: 'lift-station', shape: { type: 'point', position: line[0]! } }],
        };
        const data = fakeRegionData({ bbox, skiAreaId: 'x' }, { skiFeatures, buildings });

        const shown = buildLayerGeometry(
            (await new LiftTargetLayer(undefined, () => new Set(['lift-stations'] as const)).load(data)!).build,
            model
        );
        const hidden = buildLayerGeometry(
            (await new LiftTargetLayer(undefined, () => new Set(['peaks'] as const)).load(data)!).build,
            model
        );
        buildings.failWith = new Error('down');
        const failed = buildLayerGeometry(
            (await new LiftTargetLayer().load(fakeRegionData({ bbox, skiAreaId: 'x' }, { skiFeatures, buildings }))!).build,
            model
        );

        expect(shown.labels).toHaveLength(1);
        expect(hidden.labels).toEqual([]);
        expect(hidden.targets[0]!.pickAreas).toHaveLength(1);
        expect(failed.targets).toHaveLength(1);
        expect(failed.targets[0]!.pickAreas).toBeUndefined();
    });
});
