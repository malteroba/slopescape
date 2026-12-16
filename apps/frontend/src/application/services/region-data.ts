import type { AvalancheBarrierRepository } from '@/application/ports/avalanche-barrier-repository';
import type { BuildingRepository } from '@/application/ports/building-repository';
import type { BusRouteRepository } from '@/application/ports/bus-route-repository';
import type { CliffRepository } from '@/application/ports/cliff-repository';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { LandmarkRepository } from '@/application/ports/landmark-repository';
import type { RegionRequest } from '@/application/ports/map-layer';
import type { PoiRepository } from '@/application/ports/poi-repository';
import type { RoadRepository } from '@/application/ports/road-repository';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { TreeRepository } from '@/application/ports/tree-repository';
import type { AvalancheBarriers } from '@/domain/avalanche-barrier';
import type { Buildings } from '@/domain/building';
import type { BusRoutes } from '@/domain/bus-route';
import type { Cliffs } from '@/domain/cliff';
import type { ForestClearings } from '@/domain/forest-aisles';
import type { LandCover } from '@/domain/land-cover';
import type { Landmarks } from '@/domain/landmark';
import type { Pois } from '@/domain/poi';
import type { Roads } from '@/domain/road';
import type { SkiAreaFeatures } from '@/domain/ski-feature';
import type { Trees } from '@/domain/tree';

/** Where `RegionData` loads from. */
export interface RegionDataSources {
    landCover: LandCoverRepository;
    skiFeatures: SkiFeatureRepository;
    buildings: BuildingRepository;
    cliffs: CliffRepository;
    trees: TreeRepository;
    avalancheBarriers: AvalancheBarrierRepository;
    roads: RoadRepository;
    landmarks: LandmarkRepository;
    pois: PoiRepository;
    busRoutes: BusRouteRepository;
}

/**
 * The data of one region selection, shared by its map layers, the surface painter and later features (ADR-0021).
 * Every resource is loaded at most once, on first use; a failed load stays failed for this selection.
 */
export class RegionData {
    private readonly loads = new Map<string, Promise<unknown>>();

    constructor(
        readonly request: RegionRequest,
        private readonly sources: RegionDataSources
    ) {}

    landCover(): Promise<LandCover> {
        return this.once('landCover', () => this.sources.landCover.load(this.request.bbox));
    }

    /** Lifts and runs; `undefined` for regions that were not opened as a ski area. */
    skiFeatures(): Promise<SkiAreaFeatures> | undefined {
        const { skiAreaId } = this.request;
        if (skiAreaId === undefined) return undefined;
        return this.once('skiFeatures', () => this.sources.skiFeatures.load(skiAreaId));
    }

    buildings(): Promise<Buildings> {
        return this.once('buildings', () => this.sources.buildings.load(this.request.bbox));
    }

    cliffs(): Promise<Cliffs> {
        return this.once('cliffs', () => this.sources.cliffs.load(this.request.bbox));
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
     * What cuts aisles into the forests: the ski area's lifts and runs and the buildings. Never fails: a part that
     * is missing or failed to load is empty, and the forests stay uncut there.
     */
    forestClearings(): Promise<ForestClearings> {
        return this.once('forestClearings', async () => {
            const [skiFeatures, buildings] = await Promise.all([
                this.skiFeatures()?.then(
                    ({ features }) => features,
                    () => []
                ) ?? [],
                this.buildings().then(
                    (result) => result.buildings,
                    () => []
                ),
            ]);
            return { skiFeatures, buildings };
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
