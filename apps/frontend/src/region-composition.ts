import { DomTemperatureView } from '@/adapters/out/dom/dom-temperature-view';
import { HttpAvalancheBarrierRepository } from '@/adapters/out/http/http-avalanche-barrier-repository';
import { HttpBuildingRepository } from '@/adapters/out/http/http-building-repository';
import { HttpBusRouteRepository } from '@/adapters/out/http/http-bus-route-repository';
import { HttpCliffRepository } from '@/adapters/out/http/http-cliff-repository';
import { HttpDamRepository } from '@/adapters/out/http/http-dam-repository';
import { HttpLandCoverRepository } from '@/adapters/out/http/http-land-cover-repository';
import { HttpLandmarkRepository } from '@/adapters/out/http/http-landmark-repository';
import { HttpPoiRepository } from '@/adapters/out/http/http-poi-repository';
import { HttpRoadRepository } from '@/adapters/out/http/http-road-repository';
import { HttpSkiFeatureRepository } from '@/adapters/out/http/http-ski-feature-repository';
import { HttpTerrainRepository } from '@/adapters/out/http/http-terrain-repository';
import { HttpTextureRepository } from '@/adapters/out/http/http-texture-repository';
import { HttpTreeRepository } from '@/adapters/out/http/http-tree-repository';
import { HttpWeatherRepository } from '@/adapters/out/http/http-weather-repository';
import type { LazySceneRenderer } from '@/adapters/out/three/lazy-scene-renderer';
import type { ThreeSceneRenderer } from '@/adapters/out/three/three-scene-renderer';
import { SameThreadLayerGeometryBuilder } from '@/adapters/out/worker/same-thread-layer-geometry-builder';
import { WorkerLayerGeometryBuilder } from '@/adapters/out/worker/worker-layer-geometry-builder';
import { mapLayers } from '@/application/layers/map-layers';
import { searchLayers } from '@/application/layers/search-layers';
import type { AttributionView } from '@/application/ports/attribution-view';
import type { LayerGeometryBuilder } from '@/application/ports/layer-geometry-builder';
import type { RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { StatusView } from '@/application/ports/status-view';
import type { SurfaceBuilder } from '@/application/ports/surface-builder';
import type { TerrainLightBaker } from '@/application/ports/terrain-light-baker';
import type { TerrainMeshBuilder } from '@/application/ports/terrain-mesh-builder';
import type { ViewStore } from '@/application/ports/view-store';
import { MapSearchIndex } from '@/application/services/map-search-index';
import { RegionLoader } from '@/application/services/region-loader';
import { SurfacePainter } from '@/application/services/surface-painter';
import { TemperatureLayer } from '@/application/services/temperature-layer';
import type { ViewerState } from '@/application/services/viewer-state';
import type { QualityProfile } from '@/domain/settings/settings';
import { type RenderingStyle, landCoverSurfaceStyle } from '@/domain/style/rendering-style';
import { byId } from './page-element';

/** More would mostly wait for the runs, the longest build, and each holds a copy of the terrain (ADR-0045). */
const MAX_GEOMETRY_WORKERS = 3;

/** Builds layer geometry and terrain meshes in workers, so the page stays responsive (ADR-0021, ADR-0023, ADR-0045). */
function geometryBuilder(): LayerGeometryBuilder & TerrainMeshBuilder & RunDifficultyEstimator & TerrainLightBaker & SurfaceBuilder {
    if (typeof Worker === 'undefined') return new SameThreadLayerGeometryBuilder();
    // one core is left for the page; two workers at least, so the runs do not hold up the other layers
    const count = Math.min(Math.max((navigator.hardwareConcurrency || 1) - 1, 2), MAX_GEOMETRY_WORKERS);
    const newWorker = (): Worker =>
        new Worker(new URL('./adapters/out/worker/layer-geometry-worker.ts', import.meta.url), { type: 'module' });
    return new WorkerLayerGeometryBuilder(...Array.from({ length: count }, newWorker));
}

export interface RegionOptions {
    apiBaseUrl: string;
    style: RenderingStyle;
    state: ViewerState;
    views: ViewStore;
    renderer: LazySceneRenderer<ThreeSceneRenderer>;
    status: StatusView;
    attributions: AttributionView;
    quality: () => QualityProfile;
}

/** Loads the data of a region and builds its terrain, surface and map layers. */
export function createRegionLoader({ apiBaseUrl, style, state, views, renderer, status, attributions, quality }: RegionOptions): {
    loader: RegionLoader;
    painter: SurfacePainter;
    searchIndex: MapSearchIndex;
    temperature: TemperatureLayer;
} {
    const temperature: TemperatureLayer = new TemperatureLayer({
        state,
        forecasts: new HttpWeatherRepository(apiBaseUrl),
        renderer,
        attributions,
        view: new DomTemperatureView(byId('temperature'), {
            onDay: (date) => void temperature.showDay(date),
            onRetry: () => void temperature.update(),
        }),
    });
    const geometry = geometryBuilder();
    const painter = new SurfacePainter(
        {
            textures: new HttpTextureRepository(apiBaseUrl),
            surfaces: geometry,
            renderer,
            status,
            attributions,
            state,
            temperature,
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
            landCoverStyle: landCoverSurfaceStyle(style),
            forestAisleStyle: style,
        }
    );
    const loader = new RegionLoader(
        {
            terrain: new HttpTerrainRepository(apiBaseUrl),
            renderer,
            status,
            attributions,
            state,
            painter,
            temperature,
            views,
            // loaded once per selection and shared by the layers and the surface painter (RegionData, ADR-0021)
            sources: {
                landCover: new HttpLandCoverRepository(apiBaseUrl),
                skiFeatures: new HttpSkiFeatureRepository(apiBaseUrl),
                buildings: new HttpBuildingRepository(apiBaseUrl),
                cliffs: new HttpCliffRepository(apiBaseUrl),
                dams: new HttpDamRepository(apiBaseUrl),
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
            layers: mapLayers(style, state),
        },
        {
            get maxGridSize() {
                return quality().maxGridSize;
            },
            get verticalExaggeration() {
                return state.settings.verticalExaggeration;
            },
            maxErrorM: style.terrain.maxErrorM,
            steepErrorM: style.terrain.steepErrorM,
            waterChannels: style,
            cliffErrorM: style.cliffs.groundErrorM,
            dams: style.dams,
            sunAzimuthDegrees: style.terrain.sunAzimuthDegrees,
            terrainLight: style.terrain.shadowStrength > 0 || style.terrain.occlusionStrength > 0,
            get maxLightSize() {
                return quality().maxGridSize / 2;
            },
        }
    );
    const searchIndex = new MapSearchIndex({ state, geometry, layers: searchLayers(style, state) });
    return { loader, painter, searchIndex, temperature };
}
