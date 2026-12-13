import { describe, expect, it } from 'vitest';
import { SkiFeatureLayer } from '@/application/layers/ski-feature-layer';
import type { ElevationGrid } from '@/domain/geo';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import { buildLayerGeometry } from '@/domain/layer-build';
import { DEFAULT_RENDERING_STYLE } from '@/domain/rendering-style';
import { buildTerrainModel } from '@/domain/terrain-model';
import { FakeSkiFeatureRepository, fakeRegionData } from '~/fakes/fake-ports';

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

describe('SkiFeatureLayer', () => {
    it('loads the lifts and runs of the ski area and builds them as lines, surfaces and pylons', async () => {
        const repository = new FakeSkiFeatureRepository();
        repository.result = {
            attribution: 'ski data',
            features: [
                {
                    kind: 'run',
                    uses: ['downhill'],
                    difficulty: 'easy',
                    isArea: false,
                    lines: [
                        [
                            { lon: 9.85, lat: 47.3 },
                            { lon: 9.9, lat: 47.3 },
                        ],
                    ],
                },
                {
                    kind: 'lift',
                    liftType: 'chair_lift',
                    lines: [
                        [
                            { lon: 9.86, lat: 47.31 },
                            { lon: 9.87, lat: 47.32 },
                            { lon: 9.88, lat: 47.33 },
                        ],
                    ],
                },
            ],
        };

        const style = {
            ...DEFAULT_RENDERING_STYLE,
            pistes: { ...DEFAULT_RENDERING_STYLE.pistes, outlineOpacity: 1, centerLineOpacity: 1 },
        };
        const loaded = await new SkiFeatureLayer(style).load(
            fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures: repository })
        )!;
        const { lines, surfaces, solids } = buildLayerGeometry(loaded.build, model);

        expect(repository.requests).toEqual(['osm-relation-1']);
        expect(loaded.attribution).toBe('ski data');
        // the centre line of the run and the lift line; the band carries its outline
        expect(lines.filter((layer) => layer.positions.length > 0)).toHaveLength(2);
        expect(surfaces.some((surface) => (surface.outline?.positions.length ?? 0) > 0)).toBe(true);
        expect(surfaces.some((surface) => surface.positions.length > 0)).toBe(true);
        expect(solids).toHaveLength(1);
        expect(solids[0]!.positions.length).toBeGreaterThan(0);
    });

    it('has nothing to show for regions without a ski area', () => {
        const repository = new FakeSkiFeatureRepository();

        expect(new SkiFeatureLayer().load(fakeRegionData({ bbox }, { skiFeatures: repository }))).toBeUndefined();
        expect(repository.requests).toEqual([]);
    });
});
