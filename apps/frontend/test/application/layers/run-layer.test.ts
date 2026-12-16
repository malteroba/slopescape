import { describe, expect, it } from 'vitest';
import { RunLayer } from '@/application/layers/run-layer';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import type { SkiFeature } from '@/domain/ski-feature';
import { FakeSkiFeatureRepository, fakeRegionData } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const line = [
    { lon: 9.86, lat: 47.31 },
    { lon: 9.87, lat: 47.32 },
];
const lift: SkiFeature = { kind: 'lift', liftType: 'chair_lift', lines: [line] };
const downhill: SkiFeature = { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [line] };
const nordic: SkiFeature = { kind: 'run', uses: ['nordic'], isArea: false, lines: [line] };

describe('RunLayer', () => {
    it('passes every run with the shown categories, without lifts (FR-FEAT-013)', async () => {
        const repository = new FakeSkiFeatureRepository();
        repository.result = { attribution: 'ski data', features: [lift, downhill, nordic] };
        const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures: repository });

        const defaults = await new RunLayer().load(data)!;
        const nordicOnly = await new RunLayer(DEFAULT_RENDERING_STYLE, () => new Set(['nordic'])).load(data)!;

        expect(defaults.attribution).toBe('ski data');
        expect(defaults.build).toMatchObject({ kind: 'runs', features: [downhill, nordic], shownRuns: ['pistes', 'snow_park'] });
        expect(nordicOnly.build).toMatchObject({ kind: 'runs', features: [downhill, nordic], shownRuns: ['nordic'] });
    });

    it('has nothing to show for regions without a ski area', () => {
        expect(new RunLayer().load(fakeRegionData({ bbox }, { skiFeatures: new FakeSkiFeatureRepository() }))).toBeUndefined();
    });
});
