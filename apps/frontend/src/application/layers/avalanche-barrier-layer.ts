import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Avalanche barriers from OSM as thin walls on the terrain (FR-FEAT-011). */
export class AvalancheBarrierLayer implements MapLayer {
    readonly id = 'avalanche-barriers';
    readonly title = 'Avalanche barriers';
    readonly objectCategory = 'avalanche-barriers';

    constructor(private readonly style: Pick<RenderingStyle, 'avalancheBarriers' | 'smallObjects'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.avalancheBarriers().then(({ barriers, attribution }) => ({
            attribution,
            build: {
                kind: 'avalanche-barriers',
                barriers,
                style: { avalancheBarriers: this.style.avalancheBarriers, smallObjects: this.style.smallObjects },
            },
        }));
    }
}
