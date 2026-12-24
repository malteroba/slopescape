import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';
import { isRestaurant } from '@/domain/map-features/restaurants';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/shared/units';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';
import { loadPlaces } from './places';

/**
 * Restaurants, huts, cafés and bars to hover and select (FR-FEAT-008): targets around their location and on their
 * house, and a pin each, only while the label category `restaurants` is shown. Without buildings (failed to load) they are
 * hit by the circle and the pin alone.
 */
export class RestaurantLayer implements MapLayer {
    readonly id = 'restaurants';
    readonly title = 'Restaurants';
    readonly dependsOn = ['label-categories', 'units'] as const;

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'labels'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES),
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    async load(data: RegionData): Promise<LoadedLayer> {
        const { attribution, ...places } = await loadPlaces(data, 'restaurants', isRestaurant, this.shownLabels);
        return {
            attribution,
            build: {
                kind: 'restaurants',
                ...places,
                units: this.units(),
                style: { buildings: this.style.buildings, lifts: this.style.lifts, labels: this.style.labels },
            },
        };
    }
}
