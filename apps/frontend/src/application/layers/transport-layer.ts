import type { LoadedLayer, MapLayer } from '@/application/ports/map-layer';
import type { RegionData } from '@/application/services/region-data';
import { DEFAULT_LABEL_CATEGORIES, type LabelCategory } from '@/domain/map-data/label-category';
import { isPublicTransport, isTransport, withReachableParking } from '@/domain/map-features/transport';
import { DEFAULT_UNITS, type UnitSystem } from '@/domain/shared/units';
import { DEFAULT_RENDERING_STYLE, type RenderingStyle } from '@/domain/style/rendering-style';

/**
 * Bus stops, train stations and parking lots to hover and select (FR-FEAT-008), like the restaurants: targets around
 * their location and on their building, and pins; only those whose label category (`public-transport`, `parking`) is shown.
 * Parking lots out of reach in winter are left out (`withReachableParking`). Without buildings (failed to load) they are
 * hit by the circle and the pin alone. Bus stops list the lines of the bus routes serving them and highlight their way
 * (FR-FEAT-020); without routes (failed to load) only the lines mapped at the stop.
 */
export class TransportLayer implements MapLayer {
    readonly id = 'transport';
    readonly title = 'Transport';
    readonly dependsOn = ['label-categories', 'units'] as const;

    constructor(
        private readonly style: Pick<RenderingStyle, 'buildings' | 'lifts' | 'transport' | 'labels'> = DEFAULT_RENDERING_STYLE,
        private readonly shownLabels: () => ReadonlySet<LabelCategory> = () => new Set(DEFAULT_LABEL_CATEGORIES),
        private readonly units: () => UnitSystem = () => DEFAULT_UNITS
    ) {}

    async load(data: RegionData): Promise<LoadedLayer> {
        const shown = this.shownLabels();
        const [{ pois, attribution }, buildings, roads, skiFeatures, busRoutes] = await Promise.all([
            data.pois(),
            data.buildingsIfLoaded(),
            data.roads().then(
                (result) => result.roads,
                () => undefined
            ),
            data.skiFeatures()?.then(
                (result) => result.features,
                () => undefined
            ),
            // only for shown bus stops; they are shown without their routes when these fail
            shown.has('public-transport')
                ? data.busRoutes().then(
                      (result) => result.routes,
                      () => []
                  )
                : [],
        ]);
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
                busRoutes,
                units: this.units(),
                style: {
                    buildings: this.style.buildings,
                    lifts: this.style.lifts,
                    transport: this.style.transport,
                    labels: this.style.labels,
                },
            },
        };
    }
}
