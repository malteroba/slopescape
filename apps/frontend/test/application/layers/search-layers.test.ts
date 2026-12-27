import { describe, expect, it } from 'vitest';
import { searchLayers } from '@/application/layers/search-layers';
import { ViewerState } from '@/application/services/viewer-state';
import { buildLayerGeometry } from '@/domain/layers/layer-build';
import type { Poi } from '@/domain/map-data/poi';
import type { SkiFeature } from '@/domain/map-data/ski-feature';
import { mapSearchEntries } from '@/domain/map-search/map-search';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeLandmarkRepository, FakePoiRepository, FakeSkiFeatureRepository, fakeRegionData, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());
const position = { lon: 9.86, lat: 47.31 };
const line = [position, { lon: 9.87, lat: 47.32 }];

describe('searchLayers (FR-SEARCH-021)', () => {
    it('finds every category, also those hidden on the map, and peaks beside higher ones', async () => {
        const skiFeatures = new FakeSkiFeatureRepository();
        const features: SkiFeature[] = [
            { kind: 'lift', name: 'Uga-Express', liftType: 'chair_lift', lines: [line] },
            { kind: 'run', name: 'Loipe', uses: ['nordic'], isArea: false, lines: [line] },
        ];
        skiFeatures.result = { attribution: '', features };
        const pois = new FakePoiRepository();
        const poi = (id: string, category: Poi['category'], kind: string): Poi => ({ id, category, kind, name: id, position });
        pois.result = {
            attribution: '',
            pois: [poi('Alpe', 'gastronomy', 'restaurant'), poi('Sport', 'ski-services', 'ski'), poi('Kirchdorf', 'transport', 'bus_stop')],
        };
        const landmarks = new FakeLandmarkRepository();
        landmarks.result = {
            attribution: '',
            places: [{ id: 'p', kind: 'village', name: 'Lech', position }],
            peaks: [
                { id: 'high', kind: 'peak', name: 'High', elevationM: 2000, position },
                { id: 'low', kind: 'peak', name: 'Low', elevationM: 1500, position },
            ],
        };
        const data = fakeRegionData({ bbox, skiAreaId: 'osm-relation-1' }, { skiFeatures, pois, landmarks });
        data.setTerrain(model);
        // everything switched off on the map
        const state = new ViewerState('elevation', [], []);

        const builds = await Promise.all(searchLayers(DEFAULT_RENDERING_STYLE, state).map(async (layer) => layer.load(data)));
        const titles = builds.flatMap((loaded) => mapSearchEntries(buildLayerGeometry(loaded!.build, model)).map(({ title }) => title));

        expect(titles.sort()).toEqual(['Alpe', 'High', 'Kirchdorf', 'Lech', 'Loipe', 'Low', 'Sport', 'Uga-Express']);
    });
});
