import type { BuildingRepository } from '@/application/ports/building-repository';
import type { RegionRequest } from '@/application/ports/map-layer';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { Building } from '@/domain/building';
import type { ForestClearings } from '@/domain/forest-aisles';
import type { SkiFeature } from '@/domain/ski-feature';

/**
 * Loads what cuts aisles into the forests of a region: the ski area's lifts and runs and the buildings. Shared by
 * the forest canopy and the land-cover texture. Never fails: without a ski area, or if a request fails, that part
 * is empty and the forests stay uncut there.
 */
export class ForestClearingsLoader {
    constructor(
        private readonly skiFeatures: SkiFeatureRepository,
        private readonly buildings: BuildingRepository
    ) {}

    async load({ bbox, skiAreaId }: RegionRequest): Promise<ForestClearings> {
        const skiFeatures: Promise<SkiFeature[]> =
            skiAreaId === undefined
                ? Promise.resolve([])
                : this.skiFeatures.load(skiAreaId).then(
                      ({ features }) => features,
                      () => []
                  );
        const buildings: Promise<Building[]> = this.buildings.load(bbox).then(
            (result) => result.buildings,
            () => []
        );
        const [features, blocks] = await Promise.all([skiFeatures, buildings]);
        return { skiFeatures: features, buildings: blocks };
    }
}
