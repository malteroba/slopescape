import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/**
 * Lakes and other water areas and rivers as surfaces on the terrain, sharper than the land-cover texture
 * (FR-FEAT-009, ADR-0025): few features with a large visual effect. Streams are a layer of their own (`StreamLayer`).
 */
export class WaterLayer implements MapLayer {
    readonly id = 'water';
    readonly title = 'Water';
    readonly objectCategory = 'water';

    constructor(private readonly style: Pick<RenderingStyle, 'water' | 'dams'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return Promise.all([data.landCover(), data.damsIfLoaded()]).then(([landCover, dams]) => ({
            attribution: landCover.attribution,
            build: {
                kind: 'water',
                landCover: landCover.features.filter((feature) => feature.kind === 'water' || feature.kind === 'river'),
                dams,
                style: { water: this.style.water, dams: this.style.dams },
            },
        }));
    }
}
