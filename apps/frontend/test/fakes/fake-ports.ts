import type { AttributionView } from '@/application/ports/attribution-view';
import type { AvalancheBarrierRepository } from '@/application/ports/avalanche-barrier-repository';
import type { BuildingRepository } from '@/application/ports/building-repository';
import type { BusRouteRepository } from '@/application/ports/bus-route-repository';
import type { CliffRepository } from '@/application/ports/cliff-repository';
import type { DamRepository } from '@/application/ports/dam-repository';
import type { LandCoverRasterizer } from '@/application/ports/land-cover-rasterizer';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { LandmarkRepository } from '@/application/ports/landmark-repository';
import type { LayerBuildOptions, LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { LayerSetting, LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { PoiRepository } from '@/application/ports/poi-repository';
import type { RegionRequest } from '@/application/ports/region-request';
import type { RoadRepository } from '@/application/ports/road-repository';
import type { RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { SceneRenderer, SurfaceAppearance } from '@/application/ports/scene-renderer';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { LoadingSubject, StatusView } from '@/application/ports/status-view';
import type { LandCoverImage, SurfaceBuildOptions, SurfaceBuilder } from '@/application/ports/surface-builder';
import type { TerrainLightBakeOptions, TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { TerrainRepository } from '@/application/ports/terrain-repository';
import type { TextureImage, TextureRepository } from '@/application/ports/texture-repository';
import type { TreeRepository } from '@/application/ports/tree-repository';
import type { ViewStore } from '@/application/ports/view-store';
import { RegionData, type RegionDataSources } from '@/application/services/region-data';
import type { FeatureInfo, FeatureTarget } from '@/domain/feature-info/feature-info';
import type { LayerBuild } from '@/domain/layers/layer-build';
import { type LayerGeometry, layerGeometry } from '@/domain/layers/layer-geometry';
import type { Attributions } from '@/domain/legal/attributions';
import type { AvalancheBarriers } from '@/domain/map-data/avalanche-barrier';
import type { Buildings } from '@/domain/map-data/building';
import type { BusRoutes } from '@/domain/map-data/bus-route';
import type { Cliffs } from '@/domain/map-data/cliff';
import type { Dams } from '@/domain/map-data/dam';
import type { LandCover, LandCoverSurfaceStyle } from '@/domain/map-data/land-cover';
import type { Landmarks } from '@/domain/map-data/landmark';
import type { Pois } from '@/domain/map-data/poi';
import type { Roads } from '@/domain/map-data/road';
import type { SkiAreaFeatures, SkiFeature } from '@/domain/map-data/ski-feature';
import type { Trees } from '@/domain/map-data/tree';
import type { LandCoverDrawing } from '@/domain/map-features/land-cover-drawing';
import { type LandCoverSurfaceInput, bareGround, landCoverSurface } from '@/domain/map-features/land-cover-surface';
import type { FoundPlace } from '@/domain/map-search/map-search';
import type { ObjectCategory } from '@/domain/settings/object-category';
import type { RemoteTextureStyle } from '@/domain/settings/texture-mode';
import type { BBox, ElevationGrid, Terrain } from '@/domain/shared/geo';
import type { ComputedSkiAreaStatistics } from '@/domain/ski-areas/ski-area-figures';
import type { AirTemperature } from '@/domain/ski-areas/weather';
import { DEFAULT_RENDERING_STYLE } from '@/domain/style/rendering-style';
import { type TerrainLight, buildTerrainLight } from '@/domain/terrain/terrain-light';
import { type TerrainMesh, type TerrainMeshInput, buildTerrainMeshFrom } from '@/domain/terrain/terrain-mesh';
import type { TerrainModel } from '@/domain/terrain/terrain-model';
import type { ViewState } from '@/domain/view/view-state';

export function rampGrid(bbox: BBox, width = 3, height = 3): ElevationGrid {
    const values = Float32Array.from({ length: width * height }, (_, i) => 1000 + i * 100);
    return { bbox, width, height, values, minElevation: values[0]!, maxElevation: values[values.length - 1]! };
}

export class FakeTerrainRepository implements TerrainRepository {
    readonly requests: { bbox: BBox; maxSize: number | undefined }[] = [];
    failWith: Error | undefined;

    async load(bbox: BBox, maxSize?: number): Promise<Terrain> {
        this.requests.push({ bbox, maxSize });
        if (this.failWith) throw this.failWith;
        return { grid: rampGrid(bbox), source: 'fake', attribution: 'fake attribution' };
    }
}

export class FakeSceneRenderer implements SceneRenderer {
    readonly shown: { model: TerrainModel; view: ViewState }[] = [];
    readonly views: ViewState[] = [];

    showTerrain(model: TerrainModel, view: ViewState): void | Promise<void> {
        this.shown.push({ model, view });
    }

    setView(view: ViewState): void {
        this.views.push(view);
    }

    clears = 0;

    clear(): void {
        this.clears++;
    }

    readonly surfaces: SurfaceAppearance[] = [];

    async setSurface(appearance: SurfaceAppearance): Promise<void> {
        this.surfaces.push(appearance);
    }

    readonly temperatures: (readonly AirTemperature[] | undefined)[] = [];

    setTemperatures(temperatures: readonly AirTemperature[] | undefined): void {
        this.temperatures.push(temperatures);
    }

    readonly lights: TerrainLight[] = [];

    setTerrainLight(light: TerrainLight): void {
        this.lights.push(light);
    }

    readonly layers: { id: string; geometry: LayerGeometry }[] = [];
    readonly drawOrders = new Map<string, number>();

    showLayer(id: string, geometry: LayerGeometry, drawOrder: number): void {
        this.drawOrders.set(id, drawOrder);
        this.layers.push({ id, geometry });
    }

    readonly removedLayers: string[] = [];

    removeLayer(id: string): void {
        this.removedLayers.push(id);
    }

    readonly viewListeners: ((view: ViewState) => void)[] = [];

    onViewChange(listener: (view: ViewState) => void): void {
        this.viewListeners.push(listener);
    }

    onViewRender(): void {
        // nothing is rendered
    }

    readonly selectListeners: ((info: FeatureInfo | undefined) => void)[] = [];
    clearedSelections = 0;

    onFeatureSelect(listener: (info: FeatureInfo | undefined) => void): void {
        this.selectListeners.push(listener);
    }

    readonly flagDistances: number[] = [];

    moveSelectionFlag(distanceM: number): void {
        this.flagDistances.push(distanceM);
    }

    clearFeatureSelection(): void {
        this.clearedSelections++;
    }

    readonly pixelRatios: number[] = [];

    setMaxPixelRatio(ratio: number): void {
        this.pixelRatios.push(ratio);
    }

    readonly busLines: (string | undefined)[] = [];

    highlightBusLine(id: string | undefined): void {
        this.busLines.push(id);
    }

    readonly selectedStops: string[] = [];
    /** Answer of `selectBusStop`. */
    stopInfo: FeatureInfo | undefined;

    selectBusStop(targetId: string, lineId: string): FeatureInfo | undefined {
        this.selectedStops.push(`${targetId} ${lineId}`);
        return this.stopInfo;
    }

    readonly previewedStops: (string | undefined)[] = [];

    previewBusStop(targetId: string | undefined): void {
        this.previewedStops.push(targetId);
    }

    readonly foundPlaces: { found: FoundPlace; others: readonly FeatureTarget[] }[] = [];

    showFoundPlace(found: FoundPlace, others: readonly FeatureTarget[]): void {
        this.foundPlaces.push({ found, others });
    }
}

export class FakeViewStore implements ViewStore {
    readonly saved: { bbox: BBox; view: ViewState }[] = [];

    load(bbox: BBox): ViewState | undefined {
        const last = this.saved.at(-1);
        return last && JSON.stringify(last.bbox) === JSON.stringify(bbox) ? last.view : undefined;
    }

    save(bbox: BBox, view: ViewState): void {
        this.saved.push({ bbox, view });
    }
}

export class FakeSkiFeatureRepository implements SkiFeatureRepository {
    readonly requests: string[] = [];
    failWith: Error | undefined;
    result: SkiAreaFeatures = { features: [], attribution: 'ski data' };

    async load(skiAreaId: string): Promise<SkiAreaFeatures> {
        this.requests.push(skiAreaId);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeBuildingRepository implements BuildingRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: Buildings = { buildings: [], attribution: 'building data' };

    async load(bbox: BBox): Promise<Buildings> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeTreeRepository implements TreeRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: Trees = { trees: [], attribution: 'tree data' };

    async load(bbox: BBox): Promise<Trees> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeAvalancheBarrierRepository implements AvalancheBarrierRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: AvalancheBarriers = { barriers: [], attribution: 'avalanche barrier data' };

    async load(bbox: BBox): Promise<AvalancheBarriers> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeLandmarkRepository implements LandmarkRepository {
    readonly requests: BBox[] = [];
    result: Landmarks = { peaks: [], places: [], attribution: 'landmark data' };

    async load(bbox: BBox): Promise<Landmarks> {
        this.requests.push(bbox);
        return this.result;
    }
}

export class FakePoiRepository implements PoiRepository {
    readonly requests: BBox[] = [];
    result: Pois = { pois: [], attribution: 'poi data' };

    async load(bbox: BBox): Promise<Pois> {
        this.requests.push(bbox);
        return this.result;
    }
}

export class FakeBusRouteRepository implements BusRouteRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: BusRoutes = { routes: [], attribution: 'bus route data' };

    async load(bbox: BBox): Promise<BusRoutes> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeRoadRepository implements RoadRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: Roads = { roads: [], tunnels: [], attribution: 'road data' };

    async load(bbox: BBox): Promise<Roads> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeLandCoverRepository implements LandCoverRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: LandCover = { features: [], attribution: 'land cover data' };

    async load(bbox: BBox): Promise<LandCover> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeCliffRepository implements CliffRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: Cliffs = { cliffs: [], attribution: 'cliff data' };

    async load(bbox: BBox): Promise<Cliffs> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

export class FakeDamRepository implements DamRepository {
    readonly requests: BBox[] = [];
    failWith: Error | undefined;
    result: Dams = { dams: [], attribution: 'dam data' };

    async load(bbox: BBox): Promise<Dams> {
        this.requests.push(bbox);
        if (this.failWith) throw this.failWith;
        return this.result;
    }
}

/** Records drawings and returns bitmaps that remember whether they were closed. */
export class FakeLandCoverRasterizer implements LandCoverRasterizer {
    readonly drawings: LandCoverDrawing[] = [];
    readonly bitmaps: { closed: boolean }[] = [];

    async rasterize(drawing: LandCoverDrawing): Promise<ImageBitmap> {
        this.drawings.push(drawing);
        const bitmap = {
            width: drawing.width,
            height: drawing.height,
            closed: false,
            close() {
                this.closed = true;
            },
        };
        this.bitmaps.push(bitmap);
        return bitmap;
    }
}

/** Computes the surface at once and draws it with a `FakeLandCoverRasterizer`. */
export class FakeSurfaceBuilder implements SurfaceBuilder {
    readonly signals: (AbortSignal | undefined)[] = [];

    constructor(private readonly rasterizer = new FakeLandCoverRasterizer()) {}

    async buildGround(model: TerrainModel, style: LandCoverSurfaceStyle): Promise<Float32Array> {
        return bareGround(model, style);
    }

    async buildLandCover(input: LandCoverSurfaceInput, model: TerrainModel, options: SurfaceBuildOptions = {}): Promise<LandCoverImage> {
        this.signals.push(options.signal);
        const { drawing, groundColors } = landCoverSurface(input, model);
        return { image: await this.rasterizer.rasterize(drawing), groundColors };
    }
}

/** Fake data sources of a region; each can be replaced. */
export function fakeRegionSources(overrides: Partial<RegionDataSources> = {}): RegionDataSources {
    return {
        landCover: new FakeLandCoverRepository(),
        skiFeatures: new FakeSkiFeatureRepository(),
        buildings: new FakeBuildingRepository(),
        cliffs: new FakeCliffRepository(),
        dams: new FakeDamRepository(),
        trees: new FakeTreeRepository(),
        avalancheBarriers: new FakeAvalancheBarrierRepository(),
        roads: new FakeRoadRepository(),
        landmarks: new FakeLandmarkRepository(),
        pois: new FakePoiRepository(),
        busRoutes: new FakeBusRouteRepository(),
        difficulties: new FakeRunDifficultyEstimator(),
        ...overrides,
    };
}

/** Estimates `easy` for every downhill run without a difficulty; records the estimates. */
export class FakeRunDifficultyEstimator implements RunDifficultyEstimator {
    readonly requests: { features: readonly SkiFeature[]; model: TerrainModel }[] = [];

    async estimate(features: readonly SkiFeature[], model: TerrainModel): Promise<SkiFeature[]> {
        this.requests.push({ features, model });
        return features.map((feature) =>
            feature.kind === 'run' && feature.uses.includes('downhill') && feature.difficulty === undefined
                ? { ...feature, difficulty: 'easy', difficultyEstimate: 'gradient' }
                : feature
        );
    }
}

export const fakeRegionData = (request: RegionRequest, overrides: Partial<RegionDataSources> = {}): RegionData =>
    new RegionData(request, fakeRegionSources(overrides));

/** Map layer with a fixed outcome; records the requests of the region data it was given. */
export class FakeMapLayer implements MapLayer {
    readonly requests: RegionRequest[] = [];
    /** `undefined`: the layer has nothing for any region. */
    outcome: Promise<string> | undefined;
    loadingSubject: LoadingSubject | undefined;
    objectCategory?: ObjectCategory;
    urgent?: boolean;
    dependsOn?: readonly LayerSetting[];
    readonly build: LayerBuild = { kind: 'trees', trees: [], style: DEFAULT_RENDERING_STYLE };

    constructor(
        readonly id: string,
        readonly title = id,
        attribution = `${id} data`
    ) {
        this.outcome = Promise.resolve(attribution);
    }

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        this.requests.push(data.request);
        return this.outcome?.then((attribution) => ({ attribution, build: this.build }));
    }
}

/** Builds nothing; records the builds with their terrain and can fail or wait. */
export class FakeLayerGeometryBuilder implements LayerGeometryBuilder {
    readonly builds: { build: LayerBuild; model: TerrainModel; signal: AbortSignal | undefined; urgent: boolean }[] = [];
    readonly geometry = layerGeometry({});
    failWith: Error | undefined;

    async build(build: LayerBuild, model: TerrainModel, options: LayerBuildOptions = {}): Promise<LayerGeometry> {
        this.builds.push({ build, model, signal: options.signal, urgent: options.urgent ?? false });
        if (this.failWith) throw this.failWith;
        return this.geometry;
    }
}

export class FakeStatusView implements StatusView {
    readonly events: string[] = [];

    showLoading(subject: LoadingSubject): void {
        this.events.push(`loading:${subject}`);
    }

    showError(message: string): void {
        this.events.push(`error:${message}`);
    }

    clearError(): void {
        this.events.push('clear-error');
    }

    done(subject: LoadingSubject): void {
        this.events.push(`done:${subject}`);
    }
}

export class FakeAttributionView implements AttributionView {
    readonly shown: Attributions[] = [];

    showAttributions(attributions: Attributions): void {
        this.shown.push(attributions);
    }
}

interface PendingTexture {
    style: RemoteTextureStyle;
    resolve: (texture: TextureImage) => void;
    reject: (error: Error) => void;
}

/** Texture repository whose requests stay pending until the test resolves them, to control ordering. */
export class FakeTextureRepository implements TextureRepository {
    readonly requests: { bbox: BBox; style: RemoteTextureStyle; maxSize: number | undefined }[] = [];
    readonly pending: PendingTexture[] = [];
    /** When set, requests complete immediately. */
    autoResolve = true;
    failWith: Error | undefined;

    load(bbox: BBox, style: RemoteTextureStyle, maxSize?: number): Promise<TextureImage> {
        this.requests.push({ bbox, style, maxSize });
        if (this.failWith) return Promise.reject(this.failWith);
        if (this.autoResolve) return Promise.resolve(fakeTexture(style));
        return new Promise((resolve, reject) => this.pending.push({ style, resolve, reject }));
    }
}

export function fakeTexture(style: string): TextureImage {
    return { image: new Blob([style]), sources: [`${style}-source`], attributions: { onMap: [`${style} attribution`], about: [] } };
}

export class FakeSkiAreaView {
    readonly shown: (string | undefined)[] = [];
    readonly computed: ComputedSkiAreaStatistics[] = [];

    showSkiArea(area: { id: string } | undefined): void {
        this.shown.push(area?.id);
    }

    showComputedStatistics(statistics: ComputedSkiAreaStatistics): void {
        this.computed.push(statistics);
    }

    setUnits(): void {
        // not needed by the tests using this fake
    }
}

/** Region loader that records loads and hands out tickets like the real one. */
export class FakeRegionLoader {
    readonly loads: { request: RegionRequest; current: boolean }[] = [];
    private generation = 0;

    begin(): () => boolean {
        const generation = ++this.generation;
        return () => generation === this.generation;
    }

    async load(request: RegionRequest, isCurrent: () => boolean = this.begin()): Promise<void> {
        this.loads.push({ request, current: isCurrent() });
    }
}

/** Builds the real mesh on the calling thread, or fails with `failWith`. */
export class FakeTerrainMeshBuilder implements TerrainMeshBuilder {
    readonly inputs: TerrainMeshInput[] = [];
    failWith: Error | undefined;

    async build(input: TerrainMeshInput): Promise<TerrainMesh> {
        this.inputs.push(input);
        if (this.failWith) throw this.failWith;
        return buildTerrainMeshFrom(input);
    }
}

/** Bakes the real light on the calling thread, or fails with `failWith`. */
export class FakeTerrainLightBaker implements TerrainLightBaker {
    readonly models: TerrainModel[] = [];
    readonly maxSizes: (number | undefined)[] = [];
    readonly sunAzimuths: (number | undefined)[] = [];
    failWith: Error | undefined;

    async bake(model: TerrainModel, options: TerrainLightBakeOptions = {}): Promise<TerrainLight> {
        this.models.push(model);
        this.maxSizes.push(options.maxSize);
        this.sunAzimuths.push(options.sunAzimuthDegrees);
        if (this.failWith) throw this.failWith;
        return buildTerrainLight(model, options);
    }
}
