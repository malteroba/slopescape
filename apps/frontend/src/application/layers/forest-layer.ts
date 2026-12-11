import type { BuildingRepository } from '@/application/ports/building-repository';
import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import type { SkiFeatureRepository } from '@/application/ports/ski-feature-repository';
import type { Building } from '@/domain/building';
import { buildForest } from '@/domain/forest-canopy';
import { layerGeometry } from '@/domain/layer-geometry';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import type { SkiFeature } from '@/domain/ski-feature';

/**
 * Forests as canopy with edge trees (FR-FEAT-005). Runs, lifts and buildings cut clearings; without them (no ski
 * area, or their request failed) the forest is still shown, uncut.
 */
export class ForestLayer implements MapLayer {
    readonly id = 'forest';
    readonly title = 'Forest';

    constructor(
        private readonly landCover: LandCoverRepository,
        private readonly skiFeatures: SkiFeatureRepository,
        private readonly buildings: BuildingRepository,
        private readonly style: Pick<RenderingStyle, 'forest' | 'pistes' | 'buildings'> = DEFAULT_RENDERING_STYLE
    ) {}

    load({ bbox, skiAreaId }: RegionRequest): Promise<LoadedLayer> {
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
        return Promise.all([this.landCover.load(bbox), skiFeatures, buildings]).then(([landCover, features, blocks]) => ({
            attribution: landCover.attribution,
            build: (model) =>
                layerGeometry({
                    solids: [buildForest(landCover.features, { skiFeatures: features, buildings: blocks }, model, this.style)],
                }),
        }));
    }
}
