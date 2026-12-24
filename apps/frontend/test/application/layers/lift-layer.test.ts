import { describe, expect, it } from 'vitest';
import { LiftLayer } from '@/application/layers/lift-layer';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { FakeSkiFeatureRepository, fakeRegionData } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const line = [
    { lon: 9.86, lat: 47.31 },
    { lon: 9.87, lat: 47.32 },
];
const lift: SkiFeature = { kind: 'lift', liftType: 'chair_lift', lines: [line] };
const run: SkiFeature = { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [line] };

describe('LiftLayer', () => {
    it('builds only the lifts of the ski area', async () => {
        const repository = new FakeSkiFeatureRepository();
        repository.result = { attribution: 'ski data', features: [run, lift] };

        const loaded = await new LiftLayer().load(fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures: repository }))!;

        expect(repository.requests).toEqual(['osm-relation-1']);
        expect(loaded.attribution).toBe('ski data');
        expect(loaded.build).toMatchObject({ kind: 'lifts', features: [lift] });
    });

    it('has nothing to show for regions without a ski area', () => {
        expect(new LiftLayer().load(fakeRegionData({ bbox }, { skiFeatures: new FakeSkiFeatureRepository() }))).toBeUndefined();
    });
});
