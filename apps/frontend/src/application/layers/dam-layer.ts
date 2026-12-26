import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Dam walls from OSM as solid bodies (FR-FEAT-025); they belong to the buildings in the layer panel. */
export class DamLayer implements MapLayer {
    readonly id = 'dams';
    readonly title = 'Dams';
    readonly objectCategory = 'buildings';

    constructor(private readonly style: Pick<RenderingStyle, 'dams' | 'landCover'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return Promise.all([data.dams(), data.waterIfLoaded()]).then(([{ dams, attribution }, water]) => ({
            attribution,
            build: { kind: 'dams', dams, water, style: { dams: this.style.dams, landCover: this.style.landCover } },
        }));
    }
}
