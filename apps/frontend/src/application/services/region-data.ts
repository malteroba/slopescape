import type { AvalancheBarrierRepository } from '@/application/ports/avalanche-barrier-repository';
import type { BuildingRepository } from '@/application/ports/building-repository';
import type { BusRouteRepository } from '@/application/ports/bus-route-repository';
import type { CliffRepository } from '@/application/ports/cliff-repository';
import type { DamRepository } from '@/application/ports/dam-repository';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { LandmarkRepository } from '@/application/ports/landmark-repository';
import type { PoiRepository } from '@/application/ports/poi-repository';
import type { RegionRequest } from '@/application/ports/region-request';
import type { RoadRepository } from '@/application/ports/road-repository';
import type { RunDifficultyEstimator } from '@/application/ports/run-difficulty-estimator';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { TreeRepository } from '@/application/ports/tree-repository';
import type { AvalancheBarriers } from '@/domain/map-data/avalanche-barrier';
import type { Building, Buildings } from '@/domain/map-data/building';
import type { BusRoutes } from '@/domain/map-data/bus-route';
import type { Cliff, Cliffs } from '@/domain/map-data/cliff';
import type { Dam, Dams } from '@/domain/map-data/dam';
import type { LandCover, LandCoverFeature } from '@/domain/map-data/land-cover';
import type { Landmarks } from '@/domain/map-data/landmark';
import type { Pois } from '@/domain/map-data/poi';
import type { Roads } from '@/domain/map-data/road';
import type { SkiAreaFeatures } from '@/domain/map-data/ski-feature';
import type { Trees } from '@/domain/map-data/tree';
import type { ForestClearings } from '@/domain/map-features/forest-aisles';
import type { TerrainModel } from '@/domain/terrain/terrain-model';

/** Where `RegionData` loads from. */
export interface RegionDataSources {
    landCover: LandCoverRepository;
    skiFeatures: SkiFeatureRepository;
    buildings: BuildingRepository;
    cliffs: CliffRepository;
    dams: DamRepository;
    trees: TreeRepository;
    avalancheBarriers: AvalancheBarrierRepository;
    roads: RoadRepository;
    landmarks: LandmarkRepository;
    pois: PoiRepository;
    busRoutes: BusRouteRepository;
    /** Estimates missing run difficulties on the terrain, e.g. in the geometry worker (ADR-0032). */
    difficulties: RunDifficultyEstimator;
}

/** Key of the only load that depends on the terrain (`skiFeaturesOnTerrain`). */
const ON_TERRAIN = 'skiFeaturesOnTerrain';

/**
 * The data of one region selection, shared by its map layers, the surface painter and later features (ADR-0021).
 * Every resource is loaded at most once, on first use; a failed load stays failed for this selection.
 */
export class RegionData {
    private readonly loads = new Map<string, Promise<unknown>>();
    private readonly terrain: Promise<TerrainModel>;
    private settleTerrain!: { resolve(model: TerrainModel): void; reject(error: unknown): void };

    constructor(
        readonly request: RegionRequest,
        private readonly sources: RegionDataSources,
        private readonly signal?: AbortSignal
    ) {
        this.terrain = new Promise<TerrainModel>((resolve, reject) => (this.settleTerrain = { resolve, reject }));
        // a region whose terrain fails leaves no unhandled rejection behind
        this.terrain.catch(() => undefined);
    }

    /** The terrain shown for this selection, once it is built; data measured on the terrain waits for it. */
    setTerrain(model: TerrainModel): void {
        this.settleTerrain.resolve(model);
    }

    /** The terrain could not be shown; data measured on it fails with `error`. */
    failTerrain(error: unknown): void {
        this.settleTerrain.reject(error);
    }

    /** Resolves once the terrain is set or has failed. */
    terrainSettled(): Promise<void> {
        return this.terrain.then(
            () => undefined,
            () => undefined
        );
    }

    /** The same region for a terrain built anew: shares everything loaded so far that was not measured on the terrain. */
    forNewTerrain(signal: AbortSignal): RegionData {
        const data = new RegionData(this.request, this.sources, signal);
        for (const [key, loading] of this.loads) if (key !== ON_TERRAIN) data.loads.set(key, loading);
        return data;
    }

    landCover(): Promise<LandCover> {
        return this.once('landCover', () => this.sources.landCover.load(this.request.bbox));
    }

    /** Water areas and rivers for what can do without them: none if they failed to load. */
    waterIfLoaded(): Promise<LandCoverFeature[]> {
        return this.landCover().then(
            ({ features }) => features.filter(({ kind }) => kind === 'water' || kind === 'river'),
            () => []
        );
    }

    /** Lifts and runs; `undefined` for regions that were not opened as a ski area. */
    skiFeatures(): Promise<SkiAreaFeatures> | undefined {
        const { skiAreaId } = this.request;
        if (skiAreaId === undefined) return undefined;
        return this.once('skiFeatures', () => this.sources.skiFeatures.load(skiAreaId));
    }

    /**
     * Lifts and runs with the missing run difficulties estimated on the terrain (Q11, ADR-0032), once per selection:
     * what the runs layer draws and the ski-area card counts. `undefined` like `skiFeatures`.
     */
    skiFeaturesOnTerrain(): Promise<SkiAreaFeatures> | undefined {
        const loading = this.skiFeatures();
        if (!loading) return undefined;
        return this.once(ON_TERRAIN, async () => {
            const [{ features, attribution }, model] = await Promise.all([loading, this.terrain]);
            const estimated = await this.sources.difficulties.estimate(features, model, this.signal ? { signal: this.signal } : {});
            return { features: estimated, attribution };
        });
    }

    buildings(): Promise<Buildings> {
        return this.once('buildings', () => this.sources.buildings.load(this.request.bbox));
    }

    /** The buildings for what can do without them: none if they failed to load. */
    buildingsIfLoaded(): Promise<Building[]> {
        return this.buildings().then(
            (result) => result.buildings,
            () => []
        );
    }

    cliffs(): Promise<Cliffs> {
        return this.once('cliffs', () => this.sources.cliffs.load(this.request.bbox));
    }

    /** The cliffs for what can do without them: none if they failed to load. */
    cliffsIfLoaded(): Promise<Cliff[]> {
        return this.cliffs().then(
            (result) => result.cliffs,
            () => []
        );
    }

    dams(): Promise<Dams> {
        return this.once('dams', () => this.sources.dams.load(this.request.bbox));
    }

    /** The dams for what can do without them: none if they failed to load. */
    damsIfLoaded(): Promise<Dam[]> {
        return this.dams().then(
            (result) => result.dams,
            () => []
        );
    }

    trees(): Promise<Trees> {
        return this.once('trees', () => this.sources.trees.load(this.request.bbox));
    }

    avalancheBarriers(): Promise<AvalancheBarriers> {
        return this.once('avalancheBarriers', () => this.sources.avalancheBarriers.load(this.request.bbox));
    }

    roads(): Promise<Roads> {
        return this.once('roads', () => this.sources.roads.load(this.request.bbox));
    }

    landmarks(): Promise<Landmarks> {
        return this.once('landmarks', () => this.sources.landmarks.load(this.request.bbox));
    }

    pois(): Promise<Pois> {
        return this.once('pois', () => this.sources.pois.load(this.request.bbox));
    }

    busRoutes(): Promise<BusRoutes> {
        return this.once('busRoutes', () => this.sources.busRoutes.load(this.request.bbox));
    }

    /**
     * What cuts aisles into the forests: the ski area's lifts and runs, the buildings, roads and water. Never fails: a part that
     * is missing or failed to load is empty, and the forests stay uncut there.
     */
    forestClearings(): Promise<ForestClearings> {
        return this.once('forestClearings', async () => {
            const [skiFeatures, buildings, roads, water] = await Promise.all([
                this.skiFeatures()?.then(
                    ({ features }) => features,
                    () => []
                ) ?? [],
                this.buildingsIfLoaded(),
                this.roads().then(
                    (result) => result.roads,
                    () => []
                ),
                this.waterIfLoaded(),
            ]);
            return { skiFeatures, buildings, roads, water };
        });
    }

    private once<T>(key: string, load: () => Promise<T>): Promise<T> {
        let loading = this.loads.get(key) as Promise<T> | undefined;
        if (!loading) {
            loading = load();
            this.loads.set(key, loading);
        }
        return loading;
    }
}
