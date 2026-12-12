import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/**
 * Forests as canopy (FR-FEAT-005). Runs, lifts and buildings cut clearings; without them (no ski area, or their
 * request failed) the forest is still shown, uncut.
 */
export class ForestLayer implements MapLayer {
    readonly id = 'forest';
    readonly title = 'Forest';

    constructor(private readonly style: Pick<RenderingStyle, 'forest' | 'pistes' | 'buildings'> = DEFAULT_RENDERING_STYLE) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return Promise.all([data.landCover(), data.forestClearings()]).then(([landCover, clearings]) => ({
            attribution: landCover.attribution,
            build: {
                kind: 'forest',
                // only forests are needed; keeps the data sent to the geometry builder small
                landCover: landCover.features.filter((feature) => feature.type === 'area' && feature.kind === 'forest'),
                clearings,
                style: { forest: this.style.forest, pistes: this.style.pistes, buildings: this.style.buildings },
            },
        }));
    }
}
