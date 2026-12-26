import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/shared/units';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/** The runs of all categories as the search finds them (FR-SEARCH-021), with nothing drawn; `RunLayer` draws the shown ones. */
export class RunTargetLayer implements MapLayer {
    readonly id = 'run-targets';
    readonly title = 'Run info';
    readonly dependsOn = ['units'] as const;

    constructor(
        private readonly style: Pick<RenderingStyle, 'runs'> = DEFAULT_RENDERING_STYLE,
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        return data.skiFeaturesOnTerrain()?.then(({ features, attribution }) => ({
            attribution,
            build: {
                kind: 'run-targets',
                features: features.filter((feature) => feature.kind === 'run'),
                units: this.units(),
                ...(data.request.runConvention && { runConvention: data.request.runConvention }),
                style: { runs: this.style.runs },
            },
        }));
    }
}
