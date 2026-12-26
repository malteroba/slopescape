import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Roads from OSM as bands on the terrain (FR-FEAT-014), with their tunnels and galleries (FR-FEAT-022); on dams they run over the crown. */
export class RoadLayer implements MapLayer {
    readonly id = 'roads';
    readonly title = 'Roads';
    readonly objectCategory = 'roads';

    constructor(private readonly style: Pick<RenderingStyle, 'roads' | 'dams' | 'landCover'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        const { roads: roadStyle, dams: damStyle, landCover } = this.style;
        return Promise.all([data.roads(), data.damsIfLoaded()]).then(([{ roads, tunnels, attribution }, dams]) => ({
            attribution,
            build: { kind: 'roads', roads, tunnels, dams, style: { roads: roadStyle, dams: damStyle, landCover } },
        }));
    }
}
