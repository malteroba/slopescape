import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { isSkiService } from '@/domain/ski-services';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/units';

/**
 * Ski shops, ski rentals and ski schools to hover and select (FR-FEAT-008), like the restaurants: targets around their
 * location and on their house, and a pin each, only while the label category `ski-services` is shown. Without buildings
 * (failed to load) they are hit by the circle and the pin alone.
 */
export class SkiServiceLayer implements MapLayer {
    readonly id = 'ski-services';
    readonly title = 'Ski services';

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'skiServices' | 'labels'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES),
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    async load(data: RegionData): Promise<LoadedLayer> {
        const [{ pois, attribution }, buildings] = await Promise.all([
            data.pois(),
            data.buildings().then(
                (result) => result.buildings,
                () => []
            ),
        ]);
        const shown = this.shownLabels().has('ski-services');
        return {
            attribution,
            build: {
                kind: 'ski-services',
                // hidden ski services are not hovered either
                pois: shown ? pois.filter(isSkiService) : [],
                buildings,
                pins: shown,
                units: this.units(),
                style: {
                    buildings: this.style.buildings,
                    lifts: this.style.lifts,
                    skiServices: this.style.skiServices,
                    labels: this.style.labels,
                },
            },
        };
    }
}
