import type { BuildingRepository } from '@/application/ports/building-repository';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import { buildBuildingBlocks } from '@/domain/building-blocks';
import { layerGeometry } from '@/domain/layer-geometry';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/** Buildings as blocks, coloured by category (FR-FEAT-004). */
export class BuildingLayer implements MapLayer {
    readonly id = 'buildings';
    readonly title = 'Buildings';

    constructor(
        private readonly repository: BuildingRepository,
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts'> = DEFAULT_RENDERING_STYLE
    ) {}

    load({ bbox }: RegionRequest): Promise<LoadedLayer> {
        return this.repository.load(bbox).then(({ buildings, attribution }) => ({
            attribution,
            build: (model) =>
                layerGeometry({ solids: [buildBuildingBlocks(buildings, model, this.style.buildings, this.style.lifts.cableHeight)] }),
        }));
    }
}
