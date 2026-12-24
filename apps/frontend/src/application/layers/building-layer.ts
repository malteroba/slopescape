import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Buildings as blocks, coloured by category (FR-FEAT-004). */
export class BuildingLayer implements MapLayer {
    readonly id = 'buildings';
    readonly title = 'Buildings';
    readonly objectCategory = 'buildings';

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'smallObjects' | 'landCover'> = DEFAULT_RENDERING_STYLE
    ) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.buildings().then(({ buildings, attribution }) => ({
            attribution,
            build: {
                kind: 'buildings',
                buildings,
                style: {
                    buildings: this.style.buildings,
                    lifts: this.style.lifts,
                    smallObjects: this.style.smallObjects,
                    landCover: this.style.landCover,
                },
            },
        }));
    }
}
