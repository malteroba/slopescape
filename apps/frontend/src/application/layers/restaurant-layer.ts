import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { isRestaurant } from '@/domain/restaurants';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/units';

/**
 * Restaurants, huts, cafés and bars to hover and select (FR-FEAT-008): targets around their location and on their
 * house, and a pin each, only while the label category `restaurants` is shown. Without buildings (failed to load) they are
 * hit by the circle and the pin alone.
 */
export class RestaurantLayer implements MapLayer {
    readonly id = 'restaurants';
    readonly title = 'Restaurants';

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'labels'> = DEFAULT_RENDERING_STYLE,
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
        const shown = this.shownLabels().has('restaurants');
        return {
            attribution,
            build: {
                kind: 'restaurants',
                // hidden restaurants are not hovered either
                pois: shown ? pois.filter(isRestaurant) : [],
                buildings,
                pins: shown,
                units: this.units(),
                style: { buildings: this.style.buildings, lifts: this.style.lifts, labels: this.style.labels },
            },
        };
    }
}
