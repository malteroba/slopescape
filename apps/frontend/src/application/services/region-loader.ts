import type { AttributionView } from '@/application/ports/attribution-view';
import type { LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionRequest } from '@/application/ports/region-request';
import type { SceneRenderer } from '@/application/ports/scene-renderer';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';
import type { TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { ViewStore } from '@/application/ports/view-store';
import { logDuration } from '@/application/services/log-duration';
import { RegionData, type RegionDataSources } from '@/application/services/region-data';
import type { SurfacePainter } from '@/application/services/surface-painter';
import type { TemperatureLayer } from '@/application/services/temperature-layer';
import type { ViewerState } from '@/application/services/viewer-state';
import type { LayerGeometry } from '@/domain/layers/layer-geometry';
import type { Cliff } from '@/domain/map-data/cliff';
import type { Dam } from '@/domain/map-data/dam';
import type { LandCoverFeature } from '@/domain/map-data/land-cover';
import { cliffFineSamples } from '@/domain/map-features/cliff-ground';
import { clearDamGround } from '@/domain/map-features/dam-walls';
import { type WaterChannelStyle, carveWater, isWater } from '@/domain/map-features/water-channels';
import type { BBox, ElevationGrid } from '@/domain/shared/geo';
import type { DamStyle } from '@/domain/style/rendering-style';
import { HypsometricPalette } from '@/domain/terrain/hypsometric-palette';
import { type FineSamples, type TerrainMeshInput, mergedFineSamples } from '@/domain/terrain/terrain-mesh';
import { type TerrainModel, buildTerrainModel, simplifyTerrainModel, terrainMeshInput } from '@/domain/terrain/terrain-model';
import { type ViewState, initialViewFor, isViewWithin, scaleViewHeight } from '@/domain/view/view-state';

/** Read at every load, so they may change in between (getters, FR-SET-002/005). */
export interface RegionLoaderOptions {
    maxGridSize?: number;
    /** Elevation scale factor (1 = true proportions). */
    verticalExaggeration?: number;
    /** Low-poly surface: largest vertical error of the simplified mesh in metres; 0 or unset = full grid (ADR-0023). */
    maxErrorM?: number;
    /** The same for steep faces, if smaller. */
    steepErrorM?: number;
    /** Lowers the ground under rivers and lakes (ADR-0049); unset = as surveyed. */
    waterChannels?: WaterChannelStyle;
    /** Low-poly surface: largest error along the cliffs in metres (ADR-0051); unset = as elsewhere. */
    cliffErrorM?: number;
    /** Lowers the ground under dam walls, which are drawn as bodies (FR-FEAT-025); unset = as surveyed. */
    dams?: DamStyle;
    /** How long the terrain waits for the water, the cliffs and the dams before it is shown without them at first. */
    mapWaitMs?: number;
    /** Bake cast shadows and sky visibility into the terrain's light (ADR-0040) once the layers are shown. */
    terrainLight?: boolean;
    /** At most this many light cells per side; smaller on phones, where the bake is slower. */
    maxLightSize?: number;
    /** Compass direction of the sun in that light (`TerrainLightOptions.sunAzimuthDegrees`). */
    sunAzimuthDegrees?: number;
}

export interface RegionLoaderDependencies {
    terrain: TerrainRepository;
    renderer: SceneRenderer;
    status: StatusView;
    attributions: AttributionView;
    state: ViewerState;
    painter: Pick<SurfacePainter, 'paint'>;
    /** Goes with the terrain; the painter brings it back. */
    temperature?: Pick<TemperatureLayer, 'update'>;
    /** Where the region's data (`RegionData`) comes from. */
    sources: RegionDataSources;
    /** Places the layers on the terrain, e.g. in a worker. */
    geometry: LayerGeometryBuilder;
    /** Simplifies the terrain to the low-poly mesh, e.g. in a worker; needed when `maxErrorM` > 0. */
    meshes?: TerrainMeshBuilder;
    /** Bakes the terrain light, e.g. in a worker; needed when `terrainLight` is set. */
    lights?: TerrainLightBaker;
    /** Shown on top of the terrain; later ones are drawn over earlier ones, whichever is built first. */
    layers?: readonly MapLayer[];
    /** Restores the saved camera view when the same region is loaded again (FR-CAM-007). */
    views?: Pick<ViewStore, 'load'>;
}

/** Tells whether a region selection is still the latest one; its signal is aborted when a newer one begins. */
export type SelectionTicket = (() => boolean) & { readonly signal?: AbortSignal };

const DEFAULT_MAP_WAIT_MS = 3000;

type Settled = { value: LoadedLayer } | { error: unknown };

/** A layer whose data is loading; `reloads` is the layer's reload count when it started. */
interface PendingLayer {
    layer: MapLayer;
    settled: Promise<Settled>;
    reloads: number;
}

/** One build of the selected region; `reload` replaces it by another one of the same selection. */
interface RegionBuild {
    data: RegionData;
    selection: SelectionTicket;
    controller: AbortController;
    done: Promise<void>;
    /** Until the terrain is shown or has failed. */
    terrainPending: Promise<void> | undefined;
}

/**
 * Loads the terrain of a region, shows it, paints its surface and adds the map layers. Shared by all ways to select
 * a region; only the latest selection (see `begin`) is shown, results of superseded ones are dropped.
 */
export class RegionLoader {
    private readonly palette = new HypsometricPalette();
    private generation = 0;
    private selection: AbortController | undefined;
    /** Ticket of the latest selection, or of the latest build of its region, for reloading a layer of it. */
    private current: SelectionTicket | undefined;
    /** The latest build of the current selection. */
    private build: RegionBuild | undefined;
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
        this.build?.controller.abort();
        this.build = undefined;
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
        this.removeTerrain();
        return ticket;
    }

    /** Removes the shown terrain with its layers and attributions. */
    private removeTerrain(): void {
        this.deps.state.clearTerrain();
        this.deps.renderer.clear();
        void this.deps.temperature?.update();
        this.deps.attributions.showAttributions(this.deps.state.attributions);
    }

    /**
     * Loads and shows one layer of the current region again, e.g. after its options changed (FR-FEAT-013), or removes it
     * if it is switched off (FR-FEAT-006); the region's data is shared, so nothing is fetched twice. Does nothing before
     * a terrain is shown.
     */
    async reloadLayer(layerId: string): Promise<void> {
        // while the region is built, the shown terrain is about to be replaced
        while (this.build?.terrainPending) await this.build.terrainPending;
        const terrain = this.deps.state.terrain;
        const layer = this.deps.layers?.find((candidate) => candidate.id === layerId);
        const selection = this.current;
        if (!terrain || !layer || !selection) return;
        this.reloads.set(layerId, (this.reloads.get(layerId) ?? 0) + 1);
        const pending = this.startLayer(layer, terrain.data);
        if (pending) await this.showLayer(pending, terrain.model, selection);
        else this.removeLayer(layerId);
    }

    /** `reloadLayer` for all layers that `isAffected` by a change. */
    async reloadLayers(isAffected: (layer: MapLayer) => boolean): Promise<void> {
        await Promise.all((this.deps.layers ?? []).filter(isAffected).map(({ id }) => this.reloadLayer(id)));
    }

    /**
     * Resolves once the region is shown, also if it is built again meanwhile (`reload`). The region shown before goes at
     * once, so it is not mistaken for the new one while that loads (FR-SEARCH-019).
     */
    async load(request: RegionRequest, selection: SelectionTicket = this.begin()): Promise<void> {
        if (selection() && this.deps.state.terrain) this.removeTerrain();
        let done = this.start(selection, (signal) => new RegionData(request, this.deps.sources, signal));
        await done;
        while (this.build?.selection === selection && this.build.done !== done) {
            done = this.build.done;
            await done;
        }
    }

    /**
     * Builds the current region again with the current options, e.g. another exaggeration or grid size (FR-SET-002/005).
     * The map data is shared with the previous build and the camera view stays. Does nothing without a region.
     */
    async reload(): Promise<void> {
        const { build } = this;
        if (build) await this.start(build.selection, (signal) => build.data.forNewTerrain(signal));
    }

    /** Starts a build for the selection, superseding its earlier one. */
    private start(selection: SelectionTicket, dataFor: (signal: AbortSignal) => RegionData): Promise<void> {
        const controller = new AbortController();
        const { signal } = controller;
        const ticket: SelectionTicket = Object.assign(() => selection() && !signal.aborted, { signal });
        const data = dataFor(signal);
        if (!selection()) return this.show(data, ticket);
        this.build?.controller.abort();
        const build: RegionBuild = { data, selection, controller, done: Promise.resolve(), terrainPending: undefined };
        build.terrainPending = data.terrainSettled().then(() => {
            build.terrainPending = undefined;
        });
        this.build = build;
        this.current = ticket;
        build.done = this.show(data, ticket);
        return build.done;
    }

    private async show(data: RegionData, isCurrent: SelectionTicket): Promise<void> {
        const { terrain, renderer, status, attributions, state, painter } = this.deps;
        const { bbox } = data.request;
        const requested = performance.now();
        // the layers load in parallel with the terrain
        const layers = (this.deps.layers ?? []).flatMap((layer) => this.startLayer(layer, data) ?? []);
        // two steps until the terrain shows: its elevation data, then the 3D model built from it
        let step: LoadingSubject = 'terrain';
        status.showLoading(step);
        let model: TerrainModel;
        let buildStarted: number;
        try {
            const { grid: surveyed, attribution } = await terrain.load(bbox, this.options.maxGridSize);
            if (!isCurrent()) return;
            const shaped = await this.shaped(surveyed, data, isCurrent);
            if (!isCurrent()) return;
            const { grid, depths, fine } = shaped;
            buildStarted = performance.now();
            status.showLoading('model');
            status.done(step);
            step = 'model';
            model = logDuration('Terrain model built', () =>
                buildTerrainModel(grid, this.palette, this.options.verticalExaggeration ?? 1, depths)
            );
            const { maxErrorM = 0, steepErrorM } = this.options;
            if (maxErrorM > 0 && this.deps.meshes) {
                model = await simplified(
                    this.deps.meshes,
                    terrainMeshInput(grid.values, model, maxErrorM, {
                        ...(fine && { fine }),
                        ...(steepErrorM !== undefined && { steepErrorM }),
                    }),
                    model,
                    isCurrent
                );
                if (!isCurrent()) return;
            }
            data.setTerrain(model);
            const view = this.savedView(bbox, model) ?? initialViewFor(model);
            state.setTerrain({ bbox, data, model, attribution });
            await renderer.showTerrain(model, view);
            if (!isCurrent()) return;
            attributions.showAttributions(state.attributions);
        } catch (error) {
            data.failTerrain(error);
            if (isCurrent()) status.showError(error instanceof Error ? error.message : String(error));
            return;
        } finally {
            status.done(step);
            // a superseded selection never gets its terrain (no effect once it is set)
            if (!isCurrent()) data.failTerrain(new Error('Region selection superseded'));
        }
        // the terrain is already visible with elevation colours while the texture and layers load
        await Promise.all([painter.paint(), ...layers.map((pending) => this.showLayer(pending, model, isCurrent))]);
        // last, so it does not hold up the layers in the worker; the terrain is lit evenly until then
        await this.showLight(model, isCurrent);
        if (isCurrent()) logTotal(requested, buildStarted);
    }

    /**
     * The terrain with channels for its water, without the dams drawn as bodies, and the samples its mesh follows closely:
     * channels, cliffs and the ground at the dams. They come from a source that can be slow the first time a region is opened: after `mapWaitMs` the terrain is shown without what is
     * missing, and built again once it is there.
     */
    private async shaped(surveyed: ElevationGrid, data: RegionData, isCurrent: SelectionTicket): Promise<ShapedTerrain> {
        const { waterChannels, cliffErrorM, dams: damStyle, mapWaitMs = DEFAULT_MAP_WAIT_MS } = this.options;
        const loadingWater: Promise<LandCoverFeature[]> = waterChannels
            ? data.landCover().then(
                  ({ features }) => features.filter(isWater),
                  () => []
              )
            : Promise.resolve([]);
        const loadingCliffs: Promise<Cliff[]> = cliffErrorM === undefined ? Promise.resolve([]) : data.cliffsIfLoaded();
        const loadingDams: Promise<Dam[]> = damStyle ? data.damsIfLoaded() : Promise.resolve([]);
        const [water, cliffs, dams] = await Promise.all([
            withinTime(loadingWater, mapWaitMs),
            withinTime(loadingCliffs, mapWaitMs),
            withinTime(loadingDams, mapWaitMs),
        ]);
        if (!water || !cliffs || !dams) {
            void Promise.all([loadingWater, loadingCliffs, loadingDams]).then(([lateWater, lateCliffs, lateDams]) => {
                const isMissing = (!water && lateWater.length > 0) || (!cliffs && lateCliffs.length > 0) || (!dams && lateDams.length > 0);
                if (isCurrent() && isMissing) void this.reload();
            });
        }
        const cleared = dams && damStyle ? clearDamGround(surveyed, dams, damStyle) : undefined;
        const ground = cleared?.grid ?? surveyed;
        const carved =
            water && waterChannels ? logDuration('Water channels carved', () => carveWater(ground, water, waterChannels)) : undefined;
        const alongCliffs = cliffs && cliffErrorM !== undefined ? cliffFineSamples(surveyed, cliffs, cliffErrorM) : undefined;
        const fine = mergedFineSamples(mergedFineSamples(carved?.fine, alongCliffs), cleared?.fine);
        const depths = sum(cleared?.depths, carved?.depths);
        return { grid: carved?.grid ?? ground, ...(depths && { depths }), ...(fine && { fine }) };
    }

    /** Bakes and shows the terrain light; without it the terrain stays lit evenly (it is only a look, ADR-0040). */
    private async showLight(model: TerrainModel, isCurrent: SelectionTicket): Promise<void> {
        const { lights, renderer } = this.deps;
        if (!lights || !this.options.terrainLight || !isCurrent()) return;
        try {
            const { maxLightSize, sunAzimuthDegrees } = this.options;
            const light = await lights.bake(model, {
                ...(isCurrent.signal && { signal: isCurrent.signal }),
                ...(maxLightSize !== undefined && { maxSize: maxLightSize }),
                ...(sunAzimuthDegrees !== undefined && { sunAzimuthDegrees }),
            });
            if (isCurrent()) renderer.setTerrainLight(light);
        } catch {
            // the terrain keeps its even light
        }
    }

    /** The saved view of the region if it fits the terrain, adapted if the region was shown with another exaggeration. */
    private savedView(bbox: BBox, model: TerrainModel): ViewState | undefined {
        const saved = this.deps.views?.load(bbox);
        if (!saved) return undefined;
        const shown = this.deps.state.terrain;
        const before = shown && sameBBox(shown.bbox, bbox) ? shown.model.verticalExaggeration : model.verticalExaggeration;
        const view = scaleViewHeight(saved, model.verticalExaggeration / before);
        return isViewWithin(view, model) ? view : undefined;
    }

    /**
     * Starts loading a layer's data, settled at once so a failure leaves no unhandled rejection behind;
     * `undefined` if the layer has nothing for the region or is switched off.
     */
    private startLayer(layer: MapLayer, data: RegionData): PendingLayer | undefined {
        if (layer.objectCategory !== undefined && !this.deps.state.objectCategories.has(layer.objectCategory)) return undefined;
        const loading = layer.load(data);
        if (!loading) return undefined;
        const settled: Promise<Settled> = loading.then(
            (value) => ({ value }),
            (error: unknown) => ({ error })
        );
        return { layer, settled, reloads: this.reloads.get(layer.id) ?? 0 };
    }

    private removeLayer(layerId: string): void {
        const { renderer, state, attributions } = this.deps;
        renderer.removeLayer(layerId);
        state.setLayerAttributions(layerId, []);
        attributions.showAttributions(state.attributions);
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
            built = await geometry.build(result.value.build, model, {
                ...(isCurrent.signal && { signal: isCurrent.signal }),
                ...(layer.urgent && { urgent: true }),
            });
        } catch (error) {
            if (isCurrent()) status.showError(`${layer.title} unavailable: ${error instanceof Error ? error.message : String(error)}`);
            return;
        }
        if (!isCurrent()) return;
        renderer.showLayer(layer.id, built, this.deps.layers?.indexOf(layer) ?? 0);
        state.setLayerAttributions(layer.id, [result.value.attribution]);
        attributions.showAttributions(state.attributions);
    }
}

/** Logs the total time until terrain, layers and light are shown: the jobs overlap, so their own times do not add up to it. */
function logTotal(requested: number, buildStarted: number): void {
    const since = (start: number): string => `${Math.round(performance.now() - start)}ms`;
    console.log(`Region built in ${since(buildStarted)} (${since(requested)} with loading the elevation data)`);
}

const sameBBox = (a: BBox, b: BBox): boolean =>
    a.minLon === b.minLon && a.minLat === b.minLat && a.maxLon === b.maxLon && a.maxLat === b.maxLat;

/** The surveyed terrain with what is lowered in it and what its mesh follows closely. */
interface ShapedTerrain {
    grid: ElevationGrid;
    /** How far each sample was lowered under water and dams, in metres. */
    depths?: Float32Array;
    fine?: FineSamples;
}

/** Both added up, if there are both. */
const sum = (a: Float32Array | undefined, b: Float32Array | undefined): Float32Array | undefined =>
    a && b ? a.map((value, i) => value + b[i]!) : (a ?? b);

/** The value if it is there within `ms`, else `undefined`. */
async function withinTime<T>(loading: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), ms)));
    try {
        return await Promise.race([loading, timeout]);
    } finally {
        clearTimeout(timer);
    }
}

/** The low-poly model; the full grid if the mesh cannot be built (it is only a look, ADR-0023). */
async function simplified(
    meshes: TerrainMeshBuilder,
    input: TerrainMeshInput,
    model: TerrainModel,
    isCurrent: SelectionTicket
): Promise<TerrainModel> {
    try {
        const mesh = await meshes.build(input, isCurrent.signal ? { signal: isCurrent.signal } : {});
        return logDuration('Low-poly terrain model built', () => simplifyTerrainModel(model, mesh));
    } catch {
        return model;
    }
}
