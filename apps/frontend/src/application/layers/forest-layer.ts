import type { LandCoverRepository } from '@/application/ports/land-cover-repository';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import type { ForestClearingsLoader } from '@/application/services/forest-clearings-loader';
import { buildForest } from '@/domain/forest-canopy';
import { layerGeometry } from '@/domain/layer-geometry';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/**
 * Forests as canopy (FR-FEAT-005). Runs, lifts and buildings cut clearings; without them (no ski area, or their
 * request failed) the forest is still shown, uncut.
 */
export class ForestLayer implements MapLayer {
    readonly id = 'forest';
    readonly title = 'Forest';

    constructor(
        private readonly landCover: LandCoverRepository,
        private readonly clearings: Pick<ForestClearingsLoader, 'load'>,
        private readonly style: Pick<RenderingStyle, 'forest' | 'pistes' | 'buildings'> = DEFAULT_RENDERING_STYLE
    ) {}

    load(request: RegionRequest): Promise<LoadedLayer> {
        return Promise.all([this.landCover.load(request.bbox), this.clearings.load(request)]).then(([landCover, clearings]) => ({
            attribution: landCover.attribution,
            build: (model) => layerGeometry({ solids: [buildForest(landCover.features, clearings, model, this.style)] }),
        }));
    }
}
