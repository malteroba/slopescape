import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { isRestaurant } from '@/domain/restaurants';

/**
 * Restaurants, huts, cafés and bars to hover and select (FR-FEAT-008): nothing drawn, only targets around their
 * location and on their house. Without buildings (failed to load) they are hit by the circle alone.
 */
export class RestaurantLayer implements MapLayer {
    readonly id = 'restaurants';
    readonly title = 'Restaurants';

    constructor(private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts'> = DEFAULT_RENDERING_STYLE) {}

    async load(data: RegionData): Promise<LoadedLayer> {
        const [{ pois, attribution }, buildings] = await Promise.all([
            data.pois(),
            data.buildings().then(
                (result) => result.buildings,
                () => []
            ),
        ]);
        return {
            attribution,
            build: {
                kind: 'restaurants',
                pois: pois.filter(isRestaurant),
                buildings,
                style: { buildings: this.style.buildings, lifts: this.style.lifts },
            },
        };
    }
}
