import type { SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import type { FeatureInfo } from '@/domain/feature-info';
import type { LayerGeometry } from '@/domain/layer-geometry';
import type { TerrainModel } from '@/domain/terrain-model';
import type { ViewState } from '@/domain/view-state';

/**
 * A scene renderer whose code is loaded on its own (`import()`, NFR-PERF-007), so the page, the search and the start
 * screen do not wait for Three.js. Loading starts at once; calls made before the renderer is there are passed on in
 * their order when it is. Nothing is shown before, so there is no bus stop to select yet.
 */
export class LazySceneRenderer implements SceneRenderer {
    private loaded: SceneRenderer | undefined;
    private readonly ready: Promise<SceneRenderer>;

    constructor(load: () => Promise<SceneRenderer>) {
        this.ready = load().then((renderer) => {
            this.loaded = renderer;
            return renderer;
        });
        // a failure is reported by the next `showTerrain` or `setSurface`
        this.ready.catch(() => undefined);
    }

    /** Resolves once the terrain is shown; rejects if the renderer could not be loaded. */
    async showTerrain(model: TerrainModel, view: ViewState): Promise<void> {
        (this.loaded ?? (await this.ready)).showTerrain(model, view);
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

    showLayer(id: string, geometry: LayerGeometry): void {
        this.call((renderer) => renderer.showLayer(id, geometry));
    }

    onViewChange(listener: (view: ViewState) => void): void {
        this.call((renderer) => renderer.onViewChange(listener));
    }

    onFeatureSelect(listener: (info: FeatureInfo | undefined) => void): void {
        this.call((renderer) => renderer.onFeatureSelect(listener));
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

    /** Now if the renderer is there, else once it is, after the calls made before. */
    private call(action: (renderer: SceneRenderer) => void): void {
        if (this.loaded) action(this.loaded);
        else void this.ready.then(action, () => undefined);
    }
}
