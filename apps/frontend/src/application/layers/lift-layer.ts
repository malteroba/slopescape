import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/**
 * Lifts of a ski area as cables and pylons (FR-FEAT-002); regions without a ski area have none. A layer of its own,
 * apart from the runs: lifts build in milliseconds and show right after the terrain. Pins on their stations while the
 * label category `lift-stations` is shown (FR-FEAT-008).
 */
export class LiftLayer implements MapLayer {
    readonly id = 'lifts';
    readonly title = 'Lifts';

    constructor(
        private readonly style: Pick<RenderingStyle, 'lifts'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES)
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        return data.skiFeatures()?.then(({ features, attribution }) => ({
            attribution,
            build: {
                kind: 'lifts',
                features: features.filter((feature) => feature.kind === 'lift'),
                stationPins: this.shownLabels().has('lift-stations'),
                style: { lifts: this.style.lifts },
            },
        }));
    }
}
