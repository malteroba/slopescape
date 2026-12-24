import { describe, expect, it } from 'vitest';
import { RunLayer } from '@/application/layers/run-layer';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeRunDifficultyEstimator, FakeSkiFeatureRepository, fakeRegionData, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const line = [
    { lon: 9.86, lat: 47.31 },
    { lon: 9.87, lat: 47.32 },
];
const lift: SkiFeature = { kind: 'lift', liftType: 'chair_lift', lines: [line] };
const downhill: SkiFeature = { kind: 'run', uses: ['downhill'], difficulty: 'easy', isArea: false, lines: [line] };
const nordic: SkiFeature = { kind: 'run', uses: ['nordic'], isArea: false, lines: [line] };

describe('RunLayer', () => {
    it('builds the runs of the shown categories only, without lifts (FR-FEAT-013)', async () => {
        const repository = new FakeSkiFeatureRepository();
        repository.result = { attribution: 'ski data', features: [lift, downhill, nordic] };
        const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures: repository });
        data.setTerrain(model);

        const defaults = await new RunLayer().load(data)!;
        const nordicOnly = await new RunLayer(DEFAULT_RENDERING_STYLE, () => new Set(['nordic'])).load(data)!;

        expect(defaults.attribution).toBe('ski data');
        expect(defaults.build).toMatchObject({ kind: 'runs', features: [downhill] });
        expect(nordicOnly.build).toMatchObject({ kind: 'runs', features: [nordic] });
    });

    it('builds the runs with their difficulties estimated once on the terrain, before picking the shown ones (Q11)', async () => {
        const unrated: SkiFeature = { kind: 'run', uses: ['downhill'], isArea: false, lines: [line] };
        const repository = new FakeSkiFeatureRepository();
        repository.result = { attribution: 'ski data', features: [downhill, unrated, nordic] };
        const difficulties = new FakeRunDifficultyEstimator();
        const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures: repository, difficulties });

        const loading = new RunLayer().load(data)!;
        expect(difficulties.requests).toEqual([]);
        data.setTerrain(model);
        const layer = await loading;
        await new RunLayer().load(data);

        expect(layer.build).toMatchObject({ kind: 'runs', features: [downhill, { difficulty: 'easy', difficultyEstimate: 'gradient' }] });
        expect(difficulties.requests).toHaveLength(1);
        expect(difficulties.requests[0]!.model).toBe(model);
        expect(difficulties.requests[0]!.features).toEqual([downhill, unrated, nordic]);
    });

    it('builds the runs in the convention of the ski area (FR-FEAT-003)', async () => {
        const repository = new FakeSkiFeatureRepository();
        repository.result = { attribution: 'ski data', features: [downhill] };
        const request = { bbox, skiAreaId: 'osm-relation-1', runConvention: 'north_america' } as const;
        const data = fakeRegionData(request, { skiFeatures: repository });
        data.setTerrain(model);

        expect((await new RunLayer().load(data)!).build).toMatchObject({ kind: 'runs', runConvention: 'north_america' });
    });

    it('fails when the terrain fails', async () => {
        const repository = new FakeSkiFeatureRepository();
        repository.result = { attribution: 'ski data', features: [downhill] };
        const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures: repository });

        const loading = new RunLayer().load(data)!;
        data.failTerrain(new Error('no terrain'));

        await expect(loading).rejects.toThrow('no terrain');
    });

    it('has nothing to show for regions without a ski area', () => {
        expect(new RunLayer().load(fakeRegionData({ bbox }, { skiFeatures: new FakeSkiFeatureRepository() }))).toBeUndefined();
    });
});
