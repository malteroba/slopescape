import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/units';

/**
 * The lifts to hover and select (FR-FEAT-008), with their station buildings and, while the label category
 * `lift-stations` is shown, a pin on each; nothing drawn. Apart from the `LiftLayer`, so the lifts show without
 * waiting for the buildings; without buildings (failed to load) the lifts are hit by their lines alone.
 */
export class LiftTargetLayer implements MapLayer {
    readonly id = 'lift-targets';
    readonly title = 'Lift info';

    constructor(
        private readonly style: Pick<RenderingStyle, 'lifts' | 'buildings' | 'labels'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES),
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    load(data: RegionData): Promise<LoadedLayer> | undefined {
        const skiFeatures = data.skiFeatures();
        if (!skiFeatures) return undefined;
        return Promise.all([
            skiFeatures,
            data.buildings().then(
                (result) => result.buildings,
                () => []
            ),
        ]).then(([{ features, attribution }, buildings]) => ({
            attribution,
            build: {
                kind: 'lift-targets',
                features: features.filter((feature) => feature.kind === 'lift'),
                buildings,
                stationPins: this.shownLabels().has('lift-stations'),
                units: this.units(),
                style: { lifts: this.style.lifts, buildings: this.style.buildings, labels: this.style.labels },
            },
        }));
    }
}
