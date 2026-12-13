import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { DEFAULT_RUN_CATEGORIES, type RunCategory, withRunCategories } from '@/domain/run-category';

/**
 * Runs of a ski area as surfaces, outlines and centre lines (FR-FEAT-003); regions without a ski area have none. Only
 * the runs of the shown categories are drawn (FR-FEAT-013).
 */
export class RunLayer implements MapLayer {
    readonly id = 'runs';
    readonly title = 'Runs';
    readonly loadingSubject = 'runs';

    constructor(
        private readonly style: Pick<RenderingStyle, 'pistes'> = DEFAULT_RENDERING_STYLE,
        private readonly shownRuns: () => ReadonlySet<RunCategory> = () => new Set(DEFAULT_RUN_CATEGORIES)
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        return data.skiFeatures()?.then((all) => {
            const { features, attribution } = withRunCategories(all, this.shownRuns());
            return {
                attribution,
                build: {
                    kind: 'runs',
                    features: features.filter((feature) => feature.kind === 'run'),
                    style: { pistes: this.style.pistes },
                },
            };
        });
    }
}
