import { DomAppMenu } from '@/adapters/in/ui/dom-app-menu';
import { DomLabelCategoryToggles } from '@/adapters/in/ui/dom-label-category-toggles';
import { DomObjectCategoryToggles } from '@/adapters/in/ui/dom-object-category-toggles';
import { DomRunCategoryToggles } from '@/adapters/in/ui/dom-run-category-toggles';
import { DomSettingsDialog } from '@/adapters/in/ui/dom-settings-dialog';
import { DomSkiAreaList } from '@/adapters/in/ui/dom-ski-area-list';
import { DomSkiAreaMapPanel } from '@/adapters/in/ui/dom-ski-area-map-panel';
import { DomSkiAreaSearchBox } from '@/adapters/in/ui/dom-ski-area-search-box';
import { DomTextureModeSelector } from '@/adapters/in/ui/dom-texture-mode-selector';
import { lockPagePanning } from '@/adapters/in/ui/page-panning-lock';
import { trackVisualViewportHeight } from '@/adapters/in/ui/visual-viewport-height';
import { UrlRegionSelector } from '@/adapters/in/url/url-region-selector';
import { CanvasLandCoverRasterizer } from '@/adapters/out/canvas/canvas-land-cover-rasterizer';
import { DomAppearanceView } from '@/adapters/out/dom/dom-appearance-view';
import { DomAttributionView } from '@/adapters/out/dom/dom-attribution-view';
import { DomBottomSheet } from '@/adapters/out/dom/dom-bottom-sheet';
import { DomFeatureDetailsView } from '@/adapters/out/dom/dom-feature-details-view';
import { DomMotionView } from '@/adapters/out/dom/dom-motion-view';
import { DomSkiAreaView } from '@/adapters/out/dom/dom-ski-area-view';
import { DomStatusView } from '@/adapters/out/dom/dom-status-view';
import { DomWeatherPanel } from '@/adapters/out/dom/dom-weather-panel';
import { DomWelcomeView } from '@/adapters/out/dom/dom-welcome-view';
import { HttpAvalancheBarrierRepository } from '@/adapters/out/http/http-avalanche-barrier-repository';
import { HttpBaseMap } from '@/adapters/out/http/http-base-map';
import { HttpBuildingRepository } from '@/adapters/out/http/http-building-repository';
import { HttpBusRouteRepository } from '@/adapters/out/http/http-bus-route-repository';
import { HttpCliffRepository } from '@/adapters/out/http/http-cliff-repository';
import { HttpLandCoverRepository } from '@/adapters/out/http/http-land-cover-repository';
import { HttpLandmarkRepository } from '@/adapters/out/http/http-landmark-repository';
import { HttpLegalPageRepository } from '@/adapters/out/http/http-legal-page-repository';
import { HttpPoiRepository } from '@/adapters/out/http/http-poi-repository';
import { HttpRenderingStyleRepository } from '@/adapters/out/http/http-rendering-style-repository';
import { HttpRoadRepository } from '@/adapters/out/http/http-road-repository';
import { HttpSkiAreaCatalog } from '@/adapters/out/http/http-ski-area-catalog';
import { HttpSkiFeatureRepository } from '@/adapters/out/http/http-ski-feature-repository';
import { HttpTerrainRepository } from '@/adapters/out/http/http-terrain-repository';
import { HttpTextureRepository } from '@/adapters/out/http/http-texture-repository';
import { HttpTreeRepository } from '@/adapters/out/http/http-tree-repository';
import { HttpWeatherRepository } from '@/adapters/out/http/http-weather-repository';
import { LocalStorageRecentSkiAreaStore } from '@/adapters/out/storage/local-storage-recent-ski-area-store';
import { LocalStorageSettingsStore } from '@/adapters/out/storage/local-storage-settings-store';
import { LocalStorageViewStore } from '@/adapters/out/storage/local-storage-view-store';
import { LazySceneRenderer } from '@/adapters/out/three/lazy-scene-renderer';
import { UrlLabelCategoryStore } from '@/adapters/out/url/url-label-category-store';
import { UrlObjectCategoryStore } from '@/adapters/out/url/url-object-category-store';
import { UrlRunCategoryStore } from '@/adapters/out/url/url-run-category-store';
import { UrlSkiAreaListStore } from '@/adapters/out/url/url-ski-area-list-store';
import { UrlTextureModeStore } from '@/adapters/out/url/url-texture-mode-store';
import { SameThreadLayerGeometryBuilder } from '@/adapters/out/worker/same-thread-layer-geometry-builder';
import { WorkerLayerGeometryBuilder } from '@/adapters/out/worker/worker-layer-geometry-builder';
import { AvalancheBarrierLayer } from '@/application/layers/avalanche-barrier-layer';
import { BuildingLayer } from '@/application/layers/building-layer';
import { ForestLayer } from '@/application/layers/forest-layer';
import { LabelLayer } from '@/application/layers/label-layer';
import { LiftLayer } from '@/application/layers/lift-layer';
import { LiftTargetLayer } from '@/application/layers/lift-target-layer';
import { MedicalLayer } from '@/application/layers/medical-layer';
import { RestaurantLayer } from '@/application/layers/restaurant-layer';
import { RoadLayer } from '@/application/layers/road-layer';
import { RockLayer } from '@/application/layers/rock-layer';
import { RunLayer } from '@/application/layers/run-layer';
import { SkiServiceLayer } from '@/application/layers/ski-service-layer';
import { StreamLayer } from '@/application/layers/stream-layer';
import { TransportLayer } from '@/application/layers/transport-layer';
import { TreeLayer } from '@/application/layers/tree-layer';
import { WaterLayer } from '@/application/layers/water-layer';
import type { LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { MapLayer } from '@/application/ports/map-layer';
import type { RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import { RegionLoader } from '@/application/services/region-loader';
import { SurfacePainter } from '@/application/services/surface-painter';
import { ViewerState } from '@/application/services/viewer-state';
import { ChangeSettingsUseCase } from '@/application/usecases/change-settings-use-case';
import { FollowProfileUseCase } from '@/application/usecases/follow-profile-use-case';
import { GetSnowDepthUseCase } from '@/application/usecases/get-snow-depth-use-case';
import { GetWeatherForecastUseCase } from '@/application/usecases/get-weather-forecast-use-case';
import { HighlightBusLineUseCase } from '@/application/usecases/highlight-bus-line-use-case';
import { ListRecentSkiAreasUseCase } from '@/application/usecases/list-recent-ski-areas-use-case';
import { OpenSkiAreaUseCase } from '@/application/usecases/open-ski-area-use-case';
import { PreviewBusStopUseCase } from '@/application/usecases/preview-bus-stop-use-case';
import { RememberViewUseCase } from '@/application/usecases/remember-view-use-case';
import { SearchSkiAreasUseCase } from '@/application/usecases/search-ski-areas-use-case';
import { SelectBusStopUseCase } from '@/application/usecases/select-bus-stop-use-case';
import { SelectFeatureUseCase } from '@/application/usecases/select-feature-use-case';
import { SelectRegionUseCase } from '@/application/usecases/select-region-use-case';
import { SetLabelCategoriesUseCase } from '@/application/usecases/set-label-categories-use-case';
import { SetObjectCategoriesUseCase } from '@/application/usecases/set-object-categories-use-case';
import { SetRunCategoriesUseCase } from '@/application/usecases/set-run-categories-use-case';
import { SetTextureModeUseCase } from '@/application/usecases/set-texture-mode-use-case';
import { ShowLegalPagesUseCase } from '@/application/usecases/show-legal-pages-use-case';
import { ShowSkiAreaListUseCase } from '@/application/usecases/show-ski-area-list-use-case';
import { ShowWelcomeUseCase } from '@/application/usecases/show-welcome-use-case';
import type { VisibleArea } from '@/domain/centre-view';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { type QualityProfile, defaultSettings, qualityProfile } from '@/domain/settings';
import type { UnitSystem } from '@/domain/units';
import './style.css';

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing element #${id}`);
    return element as T;
}

/** `window.localStorage` itself throws when storage is blocked. */
function browserStorage(): Storage | undefined {
    try {
        return window.localStorage;
    } catch {
        return undefined;
    }
}

/** More would mostly wait for the runs, the longest build, and each holds a copy of the terrain (ADR-0045). */
const MAX_GEOMETRY_WORKERS = 3;

/** Builds layer geometry and terrain meshes in workers, so the page stays responsive (ADR-0021, ADR-0023, ADR-0045). */
function geometryBuilder(): LayerGeometryBuilder & TerrainMeshBuilder & RunDifficultyEstimator & TerrainLightBaker {
    if (typeof Worker === 'undefined') return new SameThreadLayerGeometryBuilder();
    // one core is left for the page; two workers at least, so the runs do not hold up the other layers
    const count = Math.min(Math.max((navigator.hardwareConcurrency || 1) - 1, 2), MAX_GEOMETRY_WORKERS);
    const newWorker = (): Worker =>
        new Worker(new URL('./adapters/out/worker/layer-geometry-worker.ts', import.meta.url), { type: 'module' });
    return new WorkerLayerGeometryBuilder(...Array.from({ length: count }, newWorker));
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
const style: RenderingStyle = await new HttpRenderingStyleRepository(
    `${import.meta.env.BASE_URL}rendering-style.json`,
    undefined,
    window.renderingStyleResponse
)
    .load()
    .catch((error: unknown) => {
        console.warn('Invalid rendering-style.json, using the default style:', error);
        return DEFAULT_RENDERING_STYLE;
    });
const storage = browserStorage();
const views = new LocalStorageViewStore(storage);
const recentSkiAreas = new LocalStorageRecentSkiAreaStore(storage);
const textureModes = new UrlTextureModeStore(window);
const runCategories = new UrlRunCategoryStore(window);
const labelCategories = new UrlLabelCategoryStore(window);
const objectCategories = new UrlObjectCategoryStore(window);
const settingsStore = new LocalStorageSettingsStore(storage, defaultSettings(style.terrain.verticalExaggeration));
const state = new ViewerState(
    textureModes.load(),
    runCategories.load(),
    labelCategories.load(),
    settingsStore.load(),
    objectCategories.load()
);
// `?stats` switches the stats panel on like the setting does (FR-SET-007), e.g. by a link to measure on a phone
if (new URLSearchParams(window.location.search).has('stats')) {
    state.settings = { ...state.settings, showStats: true };
    settingsStore.save(state.settings);
}
/** Touch devices get smaller textures and terrain grids unless set otherwise (NFR-PERF-006, FR-SET-002). */
const isPhone = window.matchMedia('(pointer: coarse)').matches;
const quality = (): QualityProfile => qualityProfile(state.settings.quality, isPhone);
const appearance = new DomAppearanceView(
    document.documentElement,
    window.matchMedia('(prefers-color-scheme: dark)'),
    state.settings.appearance
);
const motion = new DomMotionView(document.documentElement, window.matchMedia('(prefers-reduced-motion: reduce)'), state.settings.motion);
// Three.js is a chunk of its own, loaded while the page starts and the data loads (NFR-PERF-007)
const renderer = new LazySceneRenderer(async () => {
    const { ThreeSceneRenderer } = await import('@/adapters/out/three/three-scene-renderer');
    return new ThreeSceneRenderer(byId('viewport'), {
        creaseAngleDegrees: style.terrain.creaseAngleDegrees,
        lightStrength: { shadow: style.terrain.shadowStrength, occlusion: style.terrain.occlusionStrength },
        labels: style.labels,
        maxPixelRatio: quality().maxPixelRatio,
        reducedMotion: () => motion.reduced,
        centreIn: () => visibleMapArea(),
        statsContainer: byId('top-right'),
        // not on the start screen and the list of ski areas, where nothing is rendered
        showStats: () => state.settings.showStats && state.terrain !== undefined,
    });
});
const rememberView = new RememberViewUseCase(state, views);
renderer.onViewChange((view) => rememberView.execute(view));
const featureDetails = new DomFeatureDetailsView(byId('feature-details'), () => selectFeature.execute(undefined), {
    onBusLine: (id) => highlightBusLine.execute(id),
    onStopHover: (targetId) => previewBusStop.execute(targetId),
    onStopSelect: (targetId, lineId) => selectBusStop.execute(targetId, lineId),
    onProfileRead: (distanceM) => followProfile.execute(distanceM),
});
const selectFeature = new SelectFeatureUseCase({ renderer, details: featureDetails });
const followProfile = new FollowProfileUseCase(renderer);
const highlightBusLine = new HighlightBusLineUseCase(renderer);
const previewBusStop = new PreviewBusStopUseCase(renderer);
const selectBusStop = new SelectBusStopUseCase({ renderer, details: featureDetails });
renderer.onFeatureSelect((info, distanceM) => selectFeature.execute(info, distanceM));
const status = new DomStatusView(byId('status'));
const viewSources = document.createElement('ul');
const attributions = new DomAttributionView(byId('attribution'), viewSources, () => appMenu.openAbout());
const painter = new SurfacePainter(
    {
        textures: new HttpTextureRepository(apiBaseUrl),
        rasterizer: new CanvasLandCoverRasterizer(),
        renderer,
        status,
        attributions,
        state,
    },
    {
        get maxTextureSize() {
            return quality().maxTextureSize;
        },
        // as far as the GPU accepts it; the renderer is loaded once a terrain is shown, before any texture
        get maxRemoteTextureSize() {
            return Math.min(quality().maxRemoteTextureSize, renderer.current?.maxTextureSize ?? Infinity);
        },
        slopePalette: { classes: style.terrain.slopeColors, gradient: style.terrain.slopeGradient },
        landCoverStyle: style.landCover,
        forestAisleStyle: style,
    }
);

const units = (): UnitSystem => state.settings.units;
const runLayer = new RunLayer(style, () => state.runCategories, units);
const labelLayer = new LabelLayer(style, () => state.labelCategories, units);
const restaurantLayer = new RestaurantLayer(style, () => state.labelCategories, units);
const skiServiceLayer = new SkiServiceLayer(style, () => state.labelCategories, units);
const medicalLayer = new MedicalLayer(style, () => state.labelCategories, units);
const liftTargetLayer = new LiftTargetLayer(style, () => state.labelCategories, units);
const transportLayer = new TransportLayer(style, () => state.labelCategories, units);
const geometry = geometryBuilder();
// add further map layers here; later ones are drawn over earlier ones. They are built in parallel, started in this order
// after the urgent ones (lifts, runs)
const layers: readonly MapLayer[] = [
    new LiftLayer(style),
    labelLayer,
    new WaterLayer(style),
    new RoadLayer(style),
    new BuildingLayer(style),
    restaurantLayer,
    skiServiceLayer,
    medicalLayer,
    transportLayer,
    liftTargetLayer,
    new ForestLayer(style),
    new RockLayer(style),
    new TreeLayer(style),
    new AvalancheBarrierLayer(style),
    new StreamLayer(style),
    runLayer,
];
const loader = new RegionLoader(
    {
        terrain: new HttpTerrainRepository(apiBaseUrl),
        renderer,
        status,
        attributions,
        state,
        painter,
        views,
        // loaded once per selection and shared by the layers and the surface painter (RegionData, ADR-0021)
        sources: {
            landCover: new HttpLandCoverRepository(apiBaseUrl),
            skiFeatures: new HttpSkiFeatureRepository(apiBaseUrl),
            buildings: new HttpBuildingRepository(apiBaseUrl),
            cliffs: new HttpCliffRepository(apiBaseUrl),
            trees: new HttpTreeRepository(apiBaseUrl),
            avalancheBarriers: new HttpAvalancheBarrierRepository(apiBaseUrl),
            roads: new HttpRoadRepository(apiBaseUrl),
            landmarks: new HttpLandmarkRepository(apiBaseUrl),
            pois: new HttpPoiRepository(apiBaseUrl),
            busRoutes: new HttpBusRouteRepository(apiBaseUrl),
            // estimated in the worker, once per selection, for the runs layer and the ski-area card (ADR-0032)
            difficulties: geometry,
        },
        geometry,
        meshes: geometry,
        lights: geometry,
        layers,
    },
    {
        get maxGridSize() {
            return quality().maxGridSize;
        },
        get verticalExaggeration() {
            return state.settings.verticalExaggeration;
        },
        maxErrorM: style.terrain.maxErrorM,
        terrainLight: style.terrain.shadowStrength > 0 || style.terrain.occlusionStrength > 0,
        get maxLightSize() {
            return quality().maxGridSize / 2;
        },
    }
);
const catalog = new HttpSkiAreaCatalog(apiBaseUrl);

const layerPanel = new DomTextureModeSelector(byId('layers'), new SetTextureModeUseCase(state, painter, textureModes), state.textureMode);
layerPanel.start();
layerPanel.addSection(
    new DomRunCategoryToggles(document, new SetRunCategoriesUseCase(state, runCategories, loader, runLayer.id), state.runCategories).element
);
layerPanel.addSection(
    new DomLabelCategoryToggles(
        document,
        new SetLabelCategoriesUseCase(state, labelCategories, loader, [
            labelLayer.id,
            restaurantLayer.id,
            skiServiceLayer.id,
            medicalLayer.id,
            transportLayer.id,
            liftTargetLayer.id,
        ]),
        state.labelCategories
    ).element
);
layerPanel.addSection(
    new DomObjectCategoryToggles(document, new SetObjectCategoriesUseCase(state, objectCategories, loader, layers), state.objectCategories)
        .element
);

/** Phones and narrow windows: the cards go into a bottom sheet (same query as in `styles/`). */
trackVisualViewportHeight(window, document.documentElement);
lockPagePanning(document);
const compactLayout = window.matchMedia('(max-width: 768px), (pointer: coarse)');
const searchBox = new DomSkiAreaSearchBox(
    byId('search'),
    new SearchSkiAreasUseCase(catalog),
    (area) => void urlSelector.selectSkiArea(area),
    // the ski-area card (wide screens) or the peek of the bottom sheet (phones) names the shown ski area
    { recent: new ListRecentSkiAreasUseCase(recentSkiAreas), nameInField: () => false }
);
const weather = new HttpWeatherRepository(apiBaseUrl);
const getForecast = new GetWeatherForecastUseCase(weather);
const getSnowDepth = new GetSnowDepthUseCase(weather);
/** One for each card, as an element can only be in one place. */
const weatherPanel = (): DomWeatherPanel =>
    new DomWeatherPanel(document, {
        units: units(),
        loadForecast: (id) => getForecast.execute(id),
        loadSnowDepth: (id) => getSnowDepth.execute(id),
    });
const skiAreaView = new DomSkiAreaView(
    {
        searchBox,
        card: byId('ski-area-info'),
        page: document,
        colors: style.runs.colors,
        weather: weatherPanel(),
    },
    units()
);
const bottomSheet = new DomBottomSheet(
    {
        sheet: byId('sheet'),
        home: byId('cards'),
        skiAreaCard: byId('ski-area-info'),
        detailsCard: byId('feature-details'),
        root: document.documentElement,
    },
    () => selectFeature.execute(undefined)
);
/** Phones: the map between the search field and the bottom sheet, for the selected flag (FR-CAM-009); wide screens keep the view. */
function visibleMapArea(): VisibleArea | undefined {
    if (!compactLayout.matches) return undefined;
    const { left, right, bottom } = byId('viewport').getBoundingClientRect();
    return { left, right, top: byId('search').getBoundingClientRect().bottom, bottom: bottom - bottomSheet.coveredHeight };
}
bottomSheet.setActive(compactLayout.matches);
compactLayout.addEventListener('change', (event) => bottomSheet.setActive(event.matches));
const welcome = new DomWelcomeView(
    byId('welcome'),
    (area) => void urlSelector.selectSkiArea(area),
    () => void urlSelector.selectList()
);
const listStore = new UrlSkiAreaListStore(window);
/** The map of ski areas has room for its details beside it on wide touch screens too. */
const compactListLayout = window.matchMedia('(max-width: 768px), ((pointer: coarse) and (max-width: 1199px))');
const skiAreaMap = new DomSkiAreaMapPanel(document, {
    colors: style.runs.colors,
    units: units(),
    compactLayout: compactListLayout,
    // the map library is only loaded for the map (ADR-0039)
    createMap: async (container, onSelect) => {
        const [{ DomSkiAreaMap }, tileUrl] = await Promise.all([
            import('@/adapters/in/ui/dom-ski-area-map'),
            new HttpBaseMap(apiBaseUrl).tileUrl(),
        ]);
        return new DomSkiAreaMap(container, {
            tileUrl,
            reducedMotion: () => motion.reduced,
            onSelect,
        });
    },
    onOpen: (area) => skiAreaList.select(area),
    weather: weatherPanel(),
});
const skiAreaList = new DomSkiAreaList(byId('ski-area-list'), {
    map: skiAreaMap,
    colors: style.runs.colors,
    units: units(),
    wideLayout: window.matchMedia('(min-width: 1200px)'),
    compactLayout: compactListLayout,
    onSelect: (area) => void urlSelector.selectSkiArea(area),
    onQueryChange: (query) => listStore.save(query),
});
const urlSelector = new UrlRegionSelector(
    {
        openSkiArea: new OpenSkiAreaUseCase({ catalog, loader, skiAreaView, status, recent: recentSkiAreas, welcome, skiAreaList, state }),
        selectRegion: new SelectRegionUseCase(loader, skiAreaView, welcome, skiAreaList),
        showWelcome: new ShowWelcomeUseCase({ loader, skiAreaView, welcome, catalog, skiAreaList }),
        showSkiAreaList: new ShowSkiAreaListUseCase({ loader, skiAreaView, welcome, skiAreaList, catalog, store: listStore }),
    },
    window
);
const changeSettings = new ChangeSettingsUseCase({
    state,
    store: settingsStore,
    loader,
    appearance,
    motion,
    renderer,
    skiAreaView,
    skiAreaList,
    quality,
    layersWithUnits: [labelLayer, restaurantLayer, skiServiceLayer, medicalLayer, transportLayer, liftTargetLayer, runLayer].map(
        (layer) => layer.id
    ),
});
const settingsDialog = new DomSettingsDialog(document, changeSettings, state.settings, style.terrain.verticalExaggeration);
// the menu (FR-MENU-001/002); the legal pages come from the operator's Markdown on the server (ADR-0034)
const appMenu = new DomAppMenu(byId('menu'), {
    logoUrl: `${import.meta.env.BASE_URL}logo.svg`,
    sourceCodeUrl: 'https://github.com/malteroba/slopescape',
    onExplore: () => void urlSelector.selectList(),
    recentSkiAreas: () => searchBox.recentSkiAreas(),
    onSkiArea: (area) => void urlSelector.selectSkiArea(area),
    onSettings: () => settingsDialog.open(),
    sources: document.querySelector('.welcome-sources ul'),
    viewSources,
});
appMenu.start();
void new ShowLegalPagesUseCase(new HttpLegalPageRepository(apiBaseUrl), appMenu).execute();
searchBox.start();
void urlSelector.start();
