import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Roads from OSM as bands on the terrain (FR-FEAT-014), with their tunnels and galleries (FR-FEAT-022). */
export class RoadLayer implements MapLayer {
    readonly id = 'roads';
    readonly title = 'Roads';
    readonly objectCategory = 'roads';

    constructor(private readonly style: Pick<RenderingStyle, 'roads' | 'landCover'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.roads().then(({ roads, tunnels, attribution }) => ({
            attribution,
            build: { kind: 'roads', roads, tunnels, style: { roads: this.style.roads, landCover: this.style.landCover } },
        }));
    }
}
