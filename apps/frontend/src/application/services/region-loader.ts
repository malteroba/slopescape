import type { AttributionView } from '@/application/ports/attribution-view';
import type { LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';
import type { TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { ViewStore } from '@/application/ports/view-store';
import { logDuration } from '@/application/services/log-duration';
import { RegionData, type RegionDataSources } from '@/application/services/region-data';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { ViewerState } from '@/application/services/viewer-state';
import { HypsometricPalette } from '@/domain/hypsometric-palette';
import type { LayerGeometry } from '@/domain/layer-geometry';
import { type TerrainModel, buildTerrainModel, simplifyTerrainModel, terrainMeshInput } from '@/domain/terrain-model';
import { initialViewFor, isViewWithin } from '@/domain/view-state';

export interface RegionLoaderOptions {
    maxGridSize?: number;
    /** Elevation scale factor (1 = true proportions). */
    verticalExaggeration?: number;
    /** Low-poly surface: largest vertical error of the simplified mesh in metres; 0 or unset = full grid (ADR-0023). */
    maxErrorM?: number;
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
    /** Simplifies the terrain to the low-poly mesh, e.g. in a worker; needed when `maxErrorM` > 0. */
    meshes?: TerrainMeshBuilder;
    /** Shown on top of the terrain, in this order. */
    layers?: readonly MapLayer[];
    /** Restores the saved camera view when the same region is loaded again (FR-CAM-007). */
    views?: Pick<ViewStore, 'load'>;
}

/** Tells whether a region selection is still the latest one; its signal is aborted when a newer one begins. */
export type SelectionTicket = (() => boolean) & { readonly signal?: AbortSignal };

type Settled = { value: LoadedLayer } | { error: unknown };

/** A layer whose data is loading; `reloads` is the layer's reload count when it started. */
interface PendingLayer {
    layer: MapLayer;
    settled: Promise<Settled>;
    reloads: number;
}

/**
 * Loads the terrain of a region, shows it, paints its surface and adds the map layers. Shared by all ways to select
 * a region; only the latest selection (see `begin`) is shown, results of superseded ones are dropped.
 */
export class RegionLoader {
    private readonly palette = new HypsometricPalette();
    private generation = 0;
    private selection: AbortController | undefined;
    /** Ticket of the latest selection, for reloading a layer of it. */
    private current: SelectionTicket | undefined;
    /** Reloads per layer id: a build started before a later reload of its layer is not shown. */
    private readonly reloads = new Map<string, number>();

    constructor(
        private readonly deps: RegionLoaderDependencies,
        private readonly options: RegionLoaderOptions = {}
    ) {}

    /** Starts a new selection; all earlier tickets become stale. */
    begin(): SelectionTicket {
        const generation = ++this.generation;
        this.selection?.abort();
        this.selection = new AbortController();
        this.current = Object.assign(() => generation === this.generation, { signal: this.selection.signal });
        return this.current;
    }

    /**
     * Shows no region: stops pending loads and removes the terrain with its layers and attributions. The ticket stays
     * current until the next selection.
     */
    clear(): SelectionTicket {
        const ticket = this.begin();
        this.deps.state.clearTerrain();
        this.deps.renderer.clear();
        this.deps.attributions.showAttributions(this.deps.state.attributions);
        return ticket;
    }

    /**
     * Loads and shows one layer of the current region again, e.g. after its options changed (FR-FEAT-013); the
     * region's data is shared, so nothing is fetched twice. Does nothing before a terrain is shown.
     */
    async reloadLayer(layerId: string): Promise<void> {
        const terrain = this.deps.state.terrain;
        const layer = this.deps.layers?.find((candidate) => candidate.id === layerId);
        const selection = this.current;
        if (!terrain || !layer || !selection) return;
        this.reloads.set(layerId, (this.reloads.get(layerId) ?? 0) + 1);
        const pending = this.startLayer(layer, terrain.data);
        if (pending) await this.showLayer(pending, terrain.model, selection);
    }

    async load(request: RegionRequest, isCurrent: SelectionTicket = this.begin()): Promise<void> {
        const { terrain, renderer, status, attributions, state, painter } = this.deps;
        const { bbox } = request;
        const data = new RegionData(request, this.deps.sources);
        // the layers load in parallel with the terrain
        const layers = (this.deps.layers ?? []).flatMap((layer) => this.startLayer(layer, data) ?? []);
        // two steps until the terrain shows (FR-SEARCH-015): its elevation data, then the 3D model built from it
        let step: LoadingSubject = 'terrain';
        status.showLoading(step);
        let model: TerrainModel;
        try {
            const { grid, attribution } = await terrain.load(bbox, this.options.maxGridSize);
            if (!isCurrent()) return;
            status.showLoading('model');
            status.done(step);
            step = 'model';
            model = logDuration('Terrain model built', () => buildTerrainModel(grid, this.palette, this.options.verticalExaggeration ?? 1));
            const { maxErrorM = 0 } = this.options;
            if (maxErrorM > 0 && this.deps.meshes) {
                model = await simplified(this.deps.meshes, model, grid.values, maxErrorM, isCurrent);
                if (!isCurrent()) return;
            }
            state.setTerrain({ bbox, data, model, attribution });
            const saved = this.deps.views?.load(bbox);
            await renderer.showTerrain(model, saved && isViewWithin(saved, model) ? saved : initialViewFor(model));
            if (!isCurrent()) return;
            attributions.showAttributions(state.attributions);
        } catch (error) {
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return;
        } finally {
            status.done(step);
        }
        // the terrain is already visible with elevation colours while the texture and layers load
        await Promise.all([painter.paint(), ...layers.map((pending) => this.showLayer(pending, model, isCurrent))]);
    }

    /**
     * Starts loading a layer's data, settled at once so a failure leaves no unhandled rejection behind;
     * `undefined` if the layer has nothing for the region.
     */
    private startLayer(layer: MapLayer, data: RegionData): PendingLayer | undefined {
        const loading = layer.load(data);
        if (!loading) return undefined;
        const settled: Promise<Settled> = loading.then(
            (value) => ({ value }),
            (error: unknown) => ({ error })
        );
        return { layer, settled, reloads: this.reloads.get(layer.id) ?? 0 };
    }

    /**
     * Builds and shows a started layer while its selection is current and the layer has not been reloaded since it
     * started (a later reload supersedes it); a layer with a loading subject shows it in the status meanwhile.
     */
    private async showLayer(pending: PendingLayer, model: TerrainModel, selection: SelectionTicket): Promise<void> {
        const { status } = this.deps;
        const subject = pending.layer.loadingSubject;
        if (subject) status.showLoading(subject);
        try {
            await this.buildAndShowLayer(pending, model, selection);
        } finally {
            if (subject) status.done(subject);
        }
    }

    private async buildAndShowLayer(
        { layer, settled, reloads }: PendingLayer,
        model: TerrainModel,
        selection: SelectionTicket
    ): Promise<void> {
        const { renderer, status, attributions, state, geometry } = this.deps;
        const isCurrent: SelectionTicket = Object.assign(
            () => selection() && (this.reloads.get(layer.id) ?? 0) === reloads,
            selection.signal ? { signal: selection.signal } : {}
        );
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

/** The low-poly model; the full grid if the mesh cannot be built (it is only a look, ADR-0023). */
async function simplified(
    meshes: TerrainMeshBuilder,
    model: TerrainModel,
    elevations: Float32Array,
    maxErrorM: number,
    isCurrent: SelectionTicket
): Promise<TerrainModel> {
    try {
        const mesh = await meshes.build(
            terrainMeshInput(elevations, model, maxErrorM),
            isCurrent.signal ? { signal: isCurrent.signal } : {}
        );
        return logDuration('Low-poly terrain model built', () => simplifyTerrainModel(model, mesh));
    } catch {
        return model;
    }
}
