import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Single trees and tree rows from OSM as low-poly solids (FR-FEAT-010). */
export class TreeLayer implements MapLayer {
    readonly id = 'trees';
    readonly title = 'Single trees';
    readonly objectCategory = 'forests';

    constructor(private readonly style: Pick<RenderingStyle, 'trees' | 'smallObjects'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.trees().then(({ trees, attribution }) => ({
            attribution,
            build: { kind: 'trees', trees, style: { trees: this.style.trees, smallObjects: this.style.smallObjects } },
        }));
    }
}
