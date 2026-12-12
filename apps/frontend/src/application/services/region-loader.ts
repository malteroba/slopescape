import type { AttributionView } from '@/application/ports/attribution-view';
import type { LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { StatusView } from '@/application/ports/status-view';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { ViewStore } from '@/application/ports/view-store';
import { RegionData, type RegionDataSources } from '@/application/services/region-data';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import type { LayerGeometry } from '@/domain/layer-geometry';
import { type TerrainModel, buildTerrainModel } from '@/domain/terrain-model';
import { initialViewFor, isViewWithin } from '@/domain/view-state';

export interface RegionLoaderOptions {
    maxGridSize?: number;
    /** Elevation scale factor (1 = true proportions). */
    verticalExaggeration?: number;
}

export interface RegionLoaderDependencies {
    terrain: TerrainRepository;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
    painter: Pick<SurfacePainter, 'paint'>;
    /** Where the region's data (`RegionData`) comes from. */
    sources: RegionDataSources;
    /** Places the layers on the terrain, e.g. in a worker. */
    geometry: LayerGeometryBuilder;
    /** Shown on top of the terrain, in this order. */
    layers?: readonly MapLayer[];
    /** Restores the saved camera view when the same region is loaded again (FR-CAM-007). */
    views?: Pick<ViewStore, 'load'>;
}

/** Tells whether a region selection is still the latest one; its signal is aborted when a newer one begins. */
export type SelectionTicket = (() => boolean) & { readonly signal?: AbortSignal };

type Settled = { value: LoadedLayer } | { error: unknown };

/**
 * Loads the terrain of a region, shows it, paints its surface and adds the map layers. Shared by all ways to select
 * a region; only the latest selection (see `begin`) is shown, results of superseded ones are dropped.
 */
export class RegionLoader {
    private readonly palette = new HypsometricPalette();
    private generation = 0;
    private selection: AbortController | undefined;

    constructor(
        private readonly deps: RegionLoaderDependencies,
        private readonly options: RegionLoaderOptions = {}
    ) {}

    /** Starts a new selection; all earlier tickets become stale. */
    begin(): SelectionTicket {
        const generation = ++this.generation;
        this.selection?.abort();
        this.selection = new AbortController();
        return Object.assign(() => generation === this.generation, { signal: this.selection.signal });
    }

    async load(request: RegionRequest, isCurrent: SelectionTicket = this.begin()): Promise<void> {
        const { terrain, renderer, status, attributions, state, painter } = this.deps;
        const { bbox } = request;
        const data = new RegionData(request, this.deps.sources);
        // the layers load in parallel with the terrain; settled early so a failed terrain request leaves no
        // unhandled rejection behind
        const layers = (this.deps.layers ?? []).flatMap((layer) => {
            const loading = layer.load(data);
            if (!loading) return [];
            const settled: Promise<Settled> = loading.then(
                (value) => ({ value }),
                (error: unknown) => ({ error })
            );
            return [{ layer, settled }];
        });
        status.showLoading('terrain');
        let model: TerrainModel;
        try {
            const { grid, attribution } = await terrain.load(bbox, this.options.maxGridSize);
            if (!isCurrent()) return;
            model = buildTerrainModel(grid, this.palette, this.options.verticalExaggeration ?? 1);
            state.setTerrain({ bbox, data, model, attribution });
            const saved = this.deps.views?.load(bbox);
            renderer.showTerrain(model, saved && isViewWithin(saved, model) ? saved : initialViewFor(model));
            attributions.showAttributions(state.attributions);
            status.hide();
        } catch (error) {
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return;
        }
        // the terrain is already visible with elevation colours while the texture and layers load
        await Promise.all([painter.paint(), ...layers.map(({ layer, settled }) => this.showLayer(layer, settled, model, isCurrent))]);
    }

    private async showLayer(layer: MapLayer, settled: Promise<Settled>, model: TerrainModel, isCurrent: SelectionTicket): Promise<void> {
        const { renderer, status, attributions, state, geometry } = this.deps;
        const result = await settled;
        if (!isCurrent()) return;
        let built: LayerGeometry;
        try {
            if ('error' in result) throw result.error;
            built = await geometry.build(result.value.build, model, isCurrent.signal ? { signal: isCurrent.signal } : {});
        } catch (error) {
            if (isCurrent()) status.showError(`${layer.title} unavailable: ${error instanceof Error ? error.message : String(error)}`);
            return;
        }
        if (!isCurrent()) return;
        renderer.showLayer(layer.id, built);
        state.setLayerAttributions(layer.id, [result.value.attribution]);
        attributions.showAttributions(state.attributions);
    }
}
