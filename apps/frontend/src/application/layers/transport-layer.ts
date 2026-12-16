import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/label-category';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/rendering-style';
import { isPublicTransport, isTransport, withReachableParking } from '@/domain/transport';

/**
 * Bus stops, train stations and parking lots to hover and select (FR-FEAT-008), like the restaurants: targets around
 * their location and on their building, and pins; only those whose label category (`public-transport`, `parking`) is shown.
 * Parking lots out of reach in winter are left out (`withReachableParking`). Without buildings (failed to load) they are
 * hit by the circle and the pin alone.
 */
export class TransportLayer implements MapLayer {
    readonly id = 'transport';
    readonly title = 'Transport';

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'transport'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES)
    ) {}

    async load(data: RegionData): Promise<LoadedLayer> {
        const [{ pois, attribution }, buildings, roads, skiFeatures] = await Promise.all([
            data.pois(),
            data.buildings().then(
                (result) => result.buildings,
                () => []
            ),
            data.roads().then(
                (result) => result.roads,
                () => undefined
            ),
            data.skiFeatures()?.then(
                (result) => result.features,
                () => undefined
            ),
        ]);
        const shown = this.shownLabels();
        return {
            attribution,
            build: {
                kind: 'transport',
                // hidden categories are not hovered either
                pois: withReachableParking(
                    pois.filter((poi) => isTransport(poi) && shown.has(isPublicTransport(poi) ? 'public-transport' : 'parking')),
                    roads,
                    skiFeatures
                ),
                buildings,
                publicTransportPins: shown.has('public-transport'),
                parkingPins: shown.has('parking'),
                style: { buildings: this.style.buildings, lifts: this.style.lifts, transport: this.style.transport },
            },
        };
    }
}
