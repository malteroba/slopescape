import { BoundingBox } from '@/domain/bounding-box';
import type { XyzProviderConfig } from './xyz-map-tile-source';

const WORLD = BoundingBox.create(-180, -85.0511, 180, 85.0511);
/** Envelope of Austria; tiles outside the actual border come back white and trigger the fallback. */
const AUSTRIA = BoundingBox.create(9.53, 46.37, 17.17, 49.02);
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** basemap.at orthophoto, 0.3 m, Austria only. */
export const BASEMAP_ORTHO: XyzProviderConfig = {
    sourceId: 'basemap-ortho',
    urlTemplate: 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg',
    attribution: 'Datenquelle: basemap.at (CC BY 4.0)',
    coverage: AUSTRIA,
    maxZoom: 19,
    emptyTileColor: [255, 255, 255],
};

/** EOX Sentinel-2 cloudless 2016, ~10 m, global. Later vintages are CC BY-NC-SA and must not be used. */
export const S2CLOUDLESS_2016: XyzProviderConfig = {
    sourceId: 's2cloudless-2016',
    urlTemplate: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    attribution:
        'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) (CC BY 4.0)',
    coverage: WORLD,
    maxZoom: 15,
};

/** OpenSnowMap transparent piste and lift overlay. Changes with OSM, hence a limited cache lifetime. */
export const OPENSNOWMAP_PISTES: XyzProviderConfig = {
    sourceId: 'opensnowmap',
    urlTemplate: 'https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png',
    attribution: 'Pistes: © OpenSnowMap.org (CC BY-SA 2.0), data © OpenStreetMap contributors (ODbL)',
    coverage: WORLD,
    maxZoom: 18,
    cacheTtlMs: THIRTY_DAYS_MS,
};
