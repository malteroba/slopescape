import type { MapLayers } from '@/adapters/in/http/map-layers-route';
import { AVALANCHE_BARRIERS_LAYER } from '@/domain/avalanche-barriers';
import { BUILDINGS_LAYER } from '@/domain/buildings';
import { BUS_ROUTES_LAYER } from '@/domain/bus-routes';
import { CLIFFS_LAYER } from '@/domain/cliffs';
import { DAMS_LAYER } from '@/domain/dams';
import { LAND_COVER_LAYER } from '@/domain/land-cover';
import { PATHS_LAYER } from '@/domain/paths';
import { PEAKS_LAYER } from '@/domain/peaks';
import { PLACES_LAYER } from '@/domain/places';
import { POIS_LAYER } from '@/domain/pois';
import { ROADS_LAYER } from '@/domain/roads';
import { TREES_LAYER } from '@/domain/trees';

/**
 * The served map layers; shared by the server and the OSM extract import so both use the same selector
 * sets and therefore the same OSM tile cache keys.
 */
export const MAP_LAYERS: MapLayers = {
    'buildings': BUILDINGS_LAYER,
    'landcover': LAND_COVER_LAYER,
    'trees': TREES_LAYER,
    'avalanche-barriers': AVALANCHE_BARRIERS_LAYER,
    'cliffs': CLIFFS_LAYER,
    'dams': DAMS_LAYER,
    'roads': ROADS_LAYER,
    'peaks': PEAKS_LAYER,
    'places': PLACES_LAYER,
    'pois': POIS_LAYER,
    'paths': PATHS_LAYER,
    'bus-routes': BUS_ROUTES_LAYER,
};
