import type { BoundingBox } from './bounding-box';
import type { MapLayerDefinition } from './map-layer';
import { type LonLat, type OsmElement, nameOf, osmElementId } from './osm-element';

/** OSM `place` values, largest first; `locality` is a named spot without inhabitants (alp, cirque, field). */
export const PLACE_KINDS = ['city', 'town', 'village', 'hamlet', 'isolated_dwelling', 'locality'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** A named place from OSM (FR-FEAT-016). */
export interface Place {
    id: string;
    kind: PlaceKind;
    name: string;
    position: LonLat;
}

/** Named places mapped as nodes in the box; places without a name are left out. */
export const PLACES_LAYER: MapLayerDefinition<Place> = {
    id: 'places',
    version: 1,
    selectors: PLACE_KINDS.map((kind) => ({ types: ['node'] as const, key: 'place', value: kind })),
    toFeatures: placesFrom,
};

function placesFrom(elements: readonly OsmElement[], bbox: BoundingBox): Place[] {
    const places: Place[] = [];
    for (const element of elements) {
        if (element.type !== 'node') continue;
        const kind = PLACE_KINDS.find((k) => k === element.tags.place);
        const name = nameOf(element.tags);
        const [lon, lat] = element.position;
        if (kind && name !== undefined && bbox.contains({ lon, lat })) {
            places.push({ id: osmElementId(element), kind, name, position: element.position });
        }
    }
    return places;
}
