import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Main roads from OSM as bands on the terrain (FR-FEAT-014): few features with a large visual effect. */
export class RoadLayer implements MapLayer {
    readonly id = 'roads';
    readonly title = 'Roads';
    readonly objectCategory = 'roads';

    constructor(private readonly style: Pick<RenderingStyle, 'roads'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.roads().then(({ roads, attribution }) => ({
            attribution,
            build: { kind: 'roads', roads, style: { roads: this.style.roads } },
        }));
    }
}
