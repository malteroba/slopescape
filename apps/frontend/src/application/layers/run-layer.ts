import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/shared/units';
import { DEFAULT_RUN_CATEGORIES, type RunCategory, withRunCategories } from '@/domain/ski/run-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/**
 * Runs of a ski area as surfaces, outlines and centre lines (FR-FEAT-003); regions without a ski area have none. Only
 * the runs of the shown categories are drawn (FR-FEAT-013), with missing difficulties estimated on the terrain (Q11).
 * Their colours follow the convention of the ski area.
 */
export class RunLayer implements MapLayer {
    readonly id = 'runs';
    readonly title = 'Runs';
    readonly dependsOn = ['run-categories', 'units'] as const;
    readonly loadingSubject = 'runs';
    /** What the map is about, and the longest build: started first, it does not come last (ADR-0045). */
    readonly urgent = true;

    constructor(
        private readonly style: Pick<RenderingStyle, 'runs' | 'roads' | 'landCover'> = DEFAULT_RENDERING_STYLE,
        private readonly shownRuns: () => ReadonlySet<RunCategory> = () => new Set(DEFAULT_RUN_CATEGORIES),
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        // with the missing difficulties estimated, once per selection (ADR-0032), before the shown runs are picked
        return data.skiFeaturesOnTerrain()?.then(({ features, attribution }) => ({
            attribution,
            build: {
                kind: 'runs',
                features: withRunCategories(features, this.shownRuns()).filter((feature) => feature.kind === 'run'),
                units: this.units(),
                ...(data.request.runConvention && { runConvention: data.request.runConvention }),
                style: { runs: this.style.runs, roads: this.style.roads, landCover: this.style.landCover },
            },
        }));
    }
}
