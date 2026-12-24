import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/**
 * Forests as canopy (FR-FEAT-005). Runs, lifts, buildings, roads and water cut clearings; without them (no ski area,
 * or their request failed) the forest is still shown, uncut.
 */
export class ForestLayer implements MapLayer {
    readonly id = 'forest';
    readonly title = 'Forest';
    readonly objectCategory = 'forests';

    constructor(
        private readonly style: Pick<
            RenderingStyle,
            'forest' | 'runs' | 'buildings' | 'roads' | 'water' | 'landCover'
        > = DEFAULT_RENDERING_STYLE
    ) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return Promise.all([data.landCover(), data.forestClearings()]).then(([landCover, clearings]) => ({
            attribution: landCover.attribution,
            build: {
                kind: 'forest',
                // only forests are needed; keeps the data sent to the geometry builder small
                landCover: landCover.features.filter((feature) => feature.type === 'area' && feature.kind === 'forest'),
                clearings,
                style: {
                    forest: this.style.forest,
                    runs: this.style.runs,
                    buildings: this.style.buildings,
                    roads: this.style.roads,
                    water: this.style.water,
                    landCover: this.style.landCover,
                },
            },
        }));
    }
}
