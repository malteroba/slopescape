import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import type { TreeRepository } from '@/application/ports/tree-repository';
import { layerGeometry } from '@/domain/layer-geometry';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { buildTrees } from '@/domain/single-trees';

/** Single trees and tree rows from OSM as low-poly solids (FR-FEAT-010). */
export class TreeLayer implements MapLayer {
    readonly id = 'trees';
    readonly title = 'Single trees';

    constructor(
        private readonly repository: TreeRepository,
        private readonly style: Pick<RenderingStyle, 'trees'> = DEFAULT_RENDERING_STYLE
    ) {}

    load({ bbox }: RegionRequest): Promise<LoadedLayer> {
        return this.repository.load(bbox).then(({ trees, attribution }) => ({
            attribution,
            build: (model) => layerGeometry({ solids: [buildTrees(trees, model, this.style.trees)] }),
        }));
    }
}
