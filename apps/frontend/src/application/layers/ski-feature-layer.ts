import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { DEFAULT_RUN_CATEGORIES, type RunCategory, withRunCategories } from '@/domain/run-category';

/**
 * Lifts and runs of a ski area (FR-FEAT-002, FR-FEAT-003); regions without a ski area have none. Only the runs of
 * the shown categories are drawn (FR-FEAT-013); lifts always.
 */
export class SkiFeatureLayer implements MapLayer {
    readonly id = 'ski-features';
    readonly title = 'Lifts and runs';

    constructor(
        private readonly style: Pick<RenderingStyle, 'pistes' | 'lifts'> = DEFAULT_RENDERING_STYLE,
        private readonly shownRuns: () => ReadonlySet<RunCategory> = () => new Set(DEFAULT_RUN_CATEGORIES)
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        return data.skiFeatures()?.then((all) => {
            const { features, attribution } = withRunCategories(all, this.shownRuns());
            return {
                attribution,
                build: { kind: 'ski-features', features, style: { pistes: this.style.pistes, lifts: this.style.lifts } },
            };
        });
    }
}
