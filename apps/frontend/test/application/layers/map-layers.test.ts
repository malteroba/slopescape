import { describe, expect, it } from 'vitest';
import { mapLayers } from '@/application/layers/map-layers';
import type { LayerSetting } from '@/application/ports/map-layer';
import { ViewerState } from '@/application/services/viewer-state';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { fakeRegionData, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const model = buildTerrainModel(rampGrid(bbox), new HypsometricPalette());

/** A viewer state that records which settings are read. */
function recordingState(): { state: Pick<ViewerState, 'labelCategories' | 'runCategories' | 'settings'>; read: Set<LayerSetting> } {
    const actual = new ViewerState();
    const read = new Set<LayerSetting>();
    const recorded = <T>(setting: LayerSetting, value: T): T => {
        read.add(setting);
        return value;
    };
    return {
        read,
        state: {
            get labelCategories() {
                return recorded('label-categories', actual.labelCategories);
            },
            get runCategories() {
                return recorded('run-categories', actual.runCategories);
            },
            settings: {
                ...actual.settings,
                get units() {
                    return recorded('units', actual.settings.units);
                },
            },
        },
    };
}

const { state, read } = recordingState();
const layers = mapLayers(DEFAULT_RENDERING_STYLE, state);

describe('mapLayers', () => {
    it('gives every layer an id of its own', () => {
        expect(new Set(layers.map(({ id }) => id)).size).toBe(layers.length);
    });

    it('draws the runs over all other layers', () => {
        expect(layers.at(-1)!.id).toBe('runs');
    });

    // otherwise the layer keeps showing the old units or categories
    it.each(layers.map((layer) => [layer.id, layer] as const))('%s names exactly the settings it is built with', async (_, layer) => {
        read.clear();

        const data = fakeRegionData({ bbox, skiAreaId: 'area-1' });
        data.setTerrain(model);
        await layer.load(data);

        expect([...read].sort()).toEqual([...(layer.dependsOn ?? [])].sort());
    });
});
