import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** Buildings as blocks, coloured by category (FR-FEAT-004). */
export class BuildingLayer implements MapLayer {
    readonly id = 'buildings';
    readonly title = 'Buildings';
    readonly objectCategory = 'buildings';

    constructor(
        private readonly style: Pick<
            RenderingStyle,
            'buildings' | 'lifts' | 'smallObjects' | 'landCover' | 'roads'
        > = DEFAULT_RENDERING_STYLE
    ) {}

    load(data: RegionData): Promise<LoadedLayer> {
        // without roads all buildings are shown
        const roads = data.roads().catch(() => ({ roads: [], tunnels: [] }));
        return Promise.all([data.buildings(), roads]).then(([{ buildings, attribution }, { roads, tunnels }]) => ({
            attribution,
            build: {
                kind: 'buildings',
                buildings,
                roads,
                tunnels,
                style: {
                    buildings: this.style.buildings,
                    lifts: this.style.lifts,
                    smallObjects: this.style.smallObjects,
                    landCover: this.style.landCover,
                    roads: this.style.roads,
                },
            },
        }));
    }
}
