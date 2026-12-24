import type { PoiDto } from '@slopescape/contracts';
import { type FetchFn, fetchLayer } from '@/adapters/out/http/http-support';
import type { PoiRepository } from '@/application/ports/poi-repository';
import type { Poi, Pois } from '@/domain/map-data/poi';
import type { BBox } from '@/domain/shared/geo';

/** Fields of a point of interest sent only where mapped; the same in the DTO and the domain. */
const OPTIONAL_KEYS = [
    'name',
    'cuisines',
    'website',
    'phone',
    'outdoorSeating',
    'vegetarian',
    'vegan',
    'parkingType',
    'capacity',
    'fee',
    'disabledSpaces',
    'charge',
    'openingHours',
    'access',
    'parkRide',
    'operator',
    'network',
    'routeRefs',
    'shelter',
    'bench',
    'lit',
    'departuresBoard',
    'wheelchair',
    'email',
    'address',
    'facebook',
    'brand',
    'rentals',
    'repair',
    'sports',
    'locationNote',
    'indoor',
    'specialities',
] as const satisfies readonly (keyof PoiDto & keyof Poi)[];

/** Points of interest from the `pois` map layer. */
export class HttpPoiRepository implements PoiRepository {
    constructor(
        private readonly baseUrl: string,
        private readonly fetchFn: FetchFn = (input, init) => fetch(input, init)
    ) {}

    async load(bbox: BBox): Promise<Pois> {
        const layer = await fetchLayer(this.fetchFn, this.baseUrl, 'pois', bbox, 'Points of interest');
        return {
            attribution: layer.attribution,
            pois: layer.features.map((feature): Poi => {
                const { id, category, kind, position, ...optional } = feature;
                const poi: Poi = { id, category, kind, position: { lon: position[0], lat: position[1] } };
                // the optional fields are the same on the wire; only those sent are set
                for (const key of OPTIONAL_KEYS) {
                    if (optional[key] !== undefined) Object.assign(poi, { [key]: optional[key] });
                }
                return poi;
            }),
        };
    }
}
