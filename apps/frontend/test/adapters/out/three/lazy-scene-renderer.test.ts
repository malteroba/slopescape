import { describe, expect, it } from 'vitest';
import { LazySceneRenderer } from '@/adapters/out/three/lazy-scene-renderer';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { ViewState } from '@/domain/view/view-state';

const view: ViewState = { cameraPosition: { x: 0, y: 100, z: 100 }, target: { x: 0, y: 0, z: 0 } };
const model = {} as TerrainModel;

/** Records the calls it gets, by name. */
function recordingRenderer(calls: string[]): SceneRenderer {
    return {
        showTerrain: () => void calls.push('showTerrain'),
        clear: () => void calls.push('clear'),
        setView: () => void calls.push('setView'),
        setSurface: async () => void calls.push('setSurface'),
        setTerrainLight: () => void calls.push('setTerrainLight'),
        setTemperatures: () => void calls.push('setTemperatures'),
        showLayer: (id) => void calls.push(`showLayer:${id}`),
        removeLayer: (id) => void calls.push(`removeLayer:${id}`),
        moveSelectionFlag: () => void calls.push('moveSelectionFlag'),
        setMaxPixelRatio: () => void calls.push('setMaxPixelRatio'),
        onViewChange: () => void calls.push('onViewChange'),
        onViewRender: () => void calls.push('onViewRender'),
        onFeatureSelect: () => void calls.push('onFeatureSelect'),
        clearFeatureSelection: () => void calls.push('clearFeatureSelection'),
        highlightBusLine: () => void calls.push('highlightBusLine'),
        showFoundPlace: () => void calls.push('showFoundPlace'),
        previewBusStop: () => void calls.push('previewBusStop'),
        selectBusStop: () => {
            calls.push('selectBusStop');
            return undefined;
        },
    };
}

/** A renderer load that finishes when `finish` is called. */
function deferredLoad(calls: string[]): { load: () => Promise<SceneRenderer>; finish: () => void; fail: (error: Error) => void } {
    let finish: () => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const promise = new Promise<SceneRenderer>((resolve, reject) => {
        finish = (): void => resolve(recordingRenderer(calls));
        fail = reject;
    });
    return { load: () => promise, finish: () => finish(), fail: (error) => fail(error) };
}

describe('LazySceneRenderer (NFR-PERF-007)', () => {
    it('starts loading at once', () => {
        let loads = 0;
        new LazySceneRenderer(async () => {
            loads++;
            return recordingRenderer([]);
        });
        expect(loads).toBe(1);
    });

    it('passes calls made while loading on in their order, and resolves showTerrain once the terrain is shown', async () => {
        const calls: string[] = [];
        const { load, finish } = deferredLoad(calls);
        const renderer = new LazySceneRenderer(load);
        renderer.onViewChange(() => undefined);
        let shown = false;
        const showing = Promise.resolve(renderer.showTerrain(model, view)).then(() => (shown = true));
        renderer.showLayer('lifts', {} as never, 0);
        await Promise.resolve();

        expect(calls).toEqual([]);
        expect(shown).toBe(false);
        finish();
        await showing;
        await Promise.resolve();
        expect(calls).toEqual(['onViewChange', 'showTerrain', 'showLayer:lifts']);
    });

    it('calls the loaded renderer directly', async () => {
        const calls: string[] = [];
        const renderer = new LazySceneRenderer(async () => recordingRenderer(calls));
        await renderer.showTerrain(model, view);

        renderer.setView(view);
        renderer.selectBusStop('stop', 'line');

        expect(calls).toEqual(['showTerrain', 'setView', 'selectBusStop']);
    });

    it('has no bus stop to select before the renderer is there', () => {
        const calls: string[] = [];
        const renderer = new LazySceneRenderer(deferredLoad(calls).load);
        expect(renderer.selectBusStop('stop', 'line')).toBeUndefined();
        expect(calls).toEqual([]);
    });

    it('rejects showTerrain and setSurface if the renderer cannot be loaded, and drops the other calls', async () => {
        const calls: string[] = [];
        const { load, fail } = deferredLoad(calls);
        const renderer = new LazySceneRenderer(load);
        renderer.clear();
        fail(new Error('No WebGL'));

        await expect(renderer.showTerrain(model, view)).rejects.toThrow('No WebGL');
        await expect(renderer.setSurface({ kind: 'vertex-colors', colors: new Float32Array() })).rejects.toThrow('No WebGL');
        expect(calls).toEqual([]);
    });
});
