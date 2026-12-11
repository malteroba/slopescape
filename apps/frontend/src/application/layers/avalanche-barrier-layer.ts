import type { AvalancheBarrierRepository } from '@/application/ports/avalanche-barrier-repository';
import type { LoadedLayer, MapLayer, RegionRequest } from '@/application/ports/map-layer';
import { buildAvalancheBarrierWalls } from '@/domain/avalanche-barrier-walls';
import { layerGeometry } from '@/domain/layer-geometry';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/** Avalanche barriers from OSM as thin walls on the terrain (FR-FEAT-011). */
export class AvalancheBarrierLayer implements MapLayer {
    readonly id = 'avalanche-barriers';
    readonly title = 'Avalanche barriers';

    constructor(
        private readonly repository: AvalancheBarrierRepository,
        private readonly style: Pick<RenderingStyle, 'avalancheBarriers'> = DEFAULT_RENDERING_STYLE
    ) {}

    load({ bbox }: RegionRequest): Promise<LoadedLayer> {
        return this.repository.load(bbox).then(({ barriers, attribution }) => ({
            attribution,
            build: (model) => layerGeometry({ solids: [buildAvalancheBarrierWalls(barriers, model, this.style.avalancheBarriers)] }),
        }));
    }
}
