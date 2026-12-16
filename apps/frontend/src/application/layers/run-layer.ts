import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { DEFAULT_RUN_CATEGORIES, type RunCategory } from '@/domain/run-category';

/**
 * Runs of a ski area as surfaces, outlines and centre lines (FR-FEAT-003); regions without a ski area have none. Only
 * the runs of the shown categories are drawn (FR-FEAT-013); missing difficulties are estimated on the terrain (Q11).
 */
export class RunLayer implements MapLayer {
    readonly id = 'runs';
    readonly title = 'Runs';
    readonly loadingSubject = 'runs';

    constructor(
        private readonly style: Pick<RenderingStyle, 'runs'> = DEFAULT_RENDERING_STYLE,
        private readonly shownRuns: () => ReadonlySet<RunCategory> = () => new Set(DEFAULT_RUN_CATEGORIES)
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        return data.skiFeatures()?.then(({ features, attribution }) => ({
            attribution,
            build: {
                kind: 'runs',
                // all runs, so that missing difficulties are estimated from every run; the build draws the shown ones
                features: features.filter((feature) => feature.kind === 'run'),
                shownRuns: [...this.shownRuns()],
                style: { runs: this.style.runs },
            },
        }));
    }
}
