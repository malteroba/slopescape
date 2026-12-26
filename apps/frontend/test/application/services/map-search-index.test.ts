import { describe, expect, it, vi } from 'vitest';
import { MapSearchIndex } from '@/application/services/map-search-index';
import { type CurrentTerrain, ViewerState } from '@/application/services/viewer-state';
import type { Label } from '@/domain/feature-info/labels';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { buildTerrainModel } from '@/domain/terrain/terrain-model';
import { FakeLayerGeometryBuilder, FakeMapLayer, fakeRegionData, rampGrid } from '~/fakes/fake-ports';

const bbox = { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.36 };
const PEAK: Label = { id: 'p', kind: 'peak', icon: 'peak', title: 'Valluga', position: { x: 0, y: 0, z: 0 }, priority: 0 };
const terrain = (): CurrentTerrain => ({
    bbox,
    data: fakeRegionData({ bbox }),
    model: buildTerrainModel(rampGrid(bbox), new HypsometricPalette()),
    attribution: '',
});

function setup(...layers: FakeMapLayer[]): { state: ViewerState; geometry: FakeLayerGeometryBuilder; index: MapSearchIndex } {
    const state = new ViewerState();
    const geometry = new FakeLayerGeometryBuilder();
    geometry.geometry.labels.push(PEAK);
    return { state, geometry, index: new MapSearchIndex({ state, geometry, layers }) };
}

describe('MapSearchIndex (FR-SEARCH-021)', () => {
    it('is empty without a region, and built once for each', async () => {
        const layer = new FakeMapLayer('labels');
        const { state, index } = setup(layer);
        expect(index.entries()).toEqual([]);
        expect(layer.requests).toHaveLength(0);

        state.setTerrain(terrain());
        index.entries();
        await vi.waitFor(() => expect(index.entries()).toHaveLength(1));
        expect(layer.requests).toHaveLength(1);

        state.setTerrain(terrain());
        expect(index.entries()).toEqual([]);
        expect(layer.requests).toHaveLength(2);

        state.clearTerrain();
        expect(index.entries()).toEqual([]);
    });

    it('grows layer by layer without the ones that fail or have nothing', async () => {
        const [slow, failing, empty, quick] = ['slow', 'failing', 'empty', 'quick'].map((id) => new FakeMapLayer(id));
        let finish: (attribution: string) => void = () => undefined;
        slow!.outcome = new Promise((resolve) => (finish = resolve));
        failing!.outcome = Promise.reject(new Error('no data'));
        empty!.outcome = undefined;
        const { state, index } = setup(slow!, failing!, empty!, quick!);
        state.setTerrain(terrain());
        const onGrow = vi.fn();

        index.entries(onGrow);
        await vi.waitFor(() => expect(onGrow).toHaveBeenCalledTimes(1));
        expect(index.entries(onGrow)).toHaveLength(1);

        finish('');
        await vi.waitFor(() => expect(onGrow).toHaveBeenCalledTimes(2));
        expect(index.entries()).toHaveLength(2);
    });

    it('drops what loads for a region that is gone', async () => {
        const layer = new FakeMapLayer('labels');
        let finish: (attribution: string) => void = () => undefined;
        layer.outcome = new Promise((resolve) => (finish = resolve));
        const { state, geometry, index } = setup(layer);
        state.setTerrain(terrain());
        const onGrow = vi.fn();
        index.entries(onGrow);

        state.clearTerrain();
        index.entries(onGrow);
        finish('');
        await new Promise((resolve) => setTimeout(resolve));

        expect(geometry.builds).toHaveLength(0);
        expect(onGrow).not.toHaveBeenCalled();
    });
});
