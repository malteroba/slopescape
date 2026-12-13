import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory, withLabelCategories } from '@/domain/label-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';

/** Flags naming peaks and places (FR-FEAT-007, FR-FEAT-015, FR-FEAT-016); only those of the shown categories. */
export class LabelLayer implements MapLayer {
    readonly id = 'labels';
    readonly title = 'Labels';

    constructor(
        private readonly style: Pick<RenderingStyle, 'labels'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES)
    ) {}

    load(data: RegionData): Promise<LoadedLayer> {
        return data.landmarks().then((landmarks) => ({
            attribution: landmarks.attribution,
            build: {
                kind: 'labels',
                landmarks: withLabelCategories(landmarks, this.shownLabels()),
                style: { labels: this.style.labels },
            },
        }));
    }
}
