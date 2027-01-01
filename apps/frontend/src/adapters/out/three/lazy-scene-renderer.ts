import type { FeatureSelectListener, SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { FoundPlace } from '@/domain/map-search/map-search';
import type { AirTemperature } from '@/domain/ski-areas/weather';
import type { TerrainLight } from '@/domain/terrain/terrain-light';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { ViewState } from '@/domain/view/view-state';

/**
 * A scene renderer whose code is loaded on its own (`import()`, NFR-PERF-007), so the page, the search and the start
 * screen do not wait for Three.js. Loading starts at once; calls made before the renderer is there are passed on in
 * their order when it is. Nothing is shown before, so there is no bus stop to select yet.
 */
export class LazySceneRenderer<R extends SceneRenderer = SceneRenderer> implements SceneRenderer {
    private loaded: R | undefined;
    private readonly ready: Promise<R>;

    constructor(load: () => Promise<R>) {
        this.ready = load().then((renderer) => {
            this.loaded = renderer;
            return renderer;
        });
        // a failure is reported by the next `showTerrain` or `setSurface`
        this.ready.catch(() => undefined);
    }

    /** The renderer once it is loaded, for what it offers beyond the port (e.g. the GPU's limits). */
    get current(): R | undefined {
        return this.loaded;
    }

    /** Resolves once the terrain is shown; rejects if the renderer could not be loaded. */
    async showTerrain(model: TerrainModel, view: ViewState): Promise<void> {
        await (this.loaded ?? (await this.ready)).showTerrain(model, view);
    }

    clear(): void {
        this.call((renderer) => renderer.clear());
    }

    setView(view: ViewState): void {
        this.call((renderer) => renderer.setView(view));
    }

    async setSurface(appearance: SurfaceAppearance): Promise<void> {
        return (this.loaded ?? (await this.ready)).setSurface(appearance);
    }

    setTerrainLight(light: TerrainLight): void {
        this.call((renderer) => renderer.setTerrainLight(light));
    }

    setTemperatures(temperatures: readonly AirTemperature[] | undefined): void {
        this.call((renderer) => renderer.setTemperatures(temperatures));
    }

    showLayer(id: string, geometry: LayerGeometry, drawOrder: number): void {
        this.call((renderer) => renderer.showLayer(id, geometry, drawOrder));
    }

    onViewChange(listener: (view: ViewState) => void): void {
        this.call((renderer) => renderer.onViewChange(listener));
    }

    onViewRender(listener: (view: ViewState | undefined) => void): void {
        this.call((renderer) => renderer.onViewRender(listener));
    }

    removeLayer(id: string): void {
        this.call((renderer) => renderer.removeLayer(id));
    }

    onFeatureSelect(listener: FeatureSelectListener): void {
        this.call((renderer) => renderer.onFeatureSelect(listener));
    }

    moveSelectionFlag(distanceM: number): void {
        this.call((renderer) => renderer.moveSelectionFlag(distanceM));
    }

    setMaxPixelRatio(ratio: number): void {
        this.call((renderer) => renderer.setMaxPixelRatio(ratio));
    }

    clearFeatureSelection(): void {
        this.call((renderer) => renderer.clearFeatureSelection());
    }

    highlightBusLine(id: string | undefined): void {
        this.call((renderer) => renderer.highlightBusLine(id));
    }

    previewBusStop(targetId: string | undefined): void {
        this.call((renderer) => renderer.previewBusStop(targetId));
    }

    selectBusStop(targetId: string, lineId: string): FeatureInfo | undefined {
        return this.loaded?.selectBusStop(targetId, lineId);
    }

    showFoundPlace(found: FoundPlace, others: readonly FeatureTarget[]): void {
        this.call((renderer) => renderer.showFoundPlace(found, others));
    }

    /** Now if the renderer is there, else once it is, after the calls made before. */
    private call(action: (renderer: R) => void): void {
        if (this.loaded) action(this.loaded);
        else void this.ready.then(action, () => undefined);
    }
}
