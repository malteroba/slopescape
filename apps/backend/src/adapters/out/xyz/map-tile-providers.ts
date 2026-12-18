import { BoundingBox } from '@/domain/bounding-box';
import type { XyzProviderConfig } from './xyz-map-tile-source';

const WORLD = BoundingBox.create(-180, -85.0511, 180, 85.0511);
/** Envelope of Austria; tiles outside the actual border come back white and trigger the fallback. */
const AUSTRIA = BoundingBox.create(9.53, 46.37, 17.17, 49.02);

/** basemap.at orthophoto, 0.3 m, Austria only. */
export const BASEMAP_ORTHO: XyzProviderConfig = {
    sourceId: 'basemap-ortho',
    urlTemplate: 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg',
    attribution: 'Datenquelle: basemap.at (CC BY 4.0)',
    coverage: AUSTRIA,
    maxZoom: 19,
    emptyTileColor: [255, 255, 255],
};

/** Envelope of Bavaria. */
const BAVARIA = BoundingBox.create(8.97, 47.26, 13.85, 50.57);

/**
 * Bavarian orthophoto (Bayerische Vermessungsverwaltung, open data, 20–40 cm), WMTS layer `by_dop` in the `smerc`
 * tile matrix set (z 0–19). Outside Bavaria the layer may hold other imagery or none; white counts as none.
 */
export const BAVARIA_ORTHO: XyzProviderConfig = {
    sourceId: 'bavaria-ortho',
    urlTemplate: 'https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}',
    attribution:
        '© Datenquellen: Bayerische Vermessungsverwaltung, Europäische Union, enthält Copernicus Sentinel-2 Daten 2018, verarbeitet durch das Bundesamt für Kartographie und Geodäsie (BKG) (CC BY 4.0)',
    coverage: BAVARIA,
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

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** OpenTopoMap, topographic map rendered from OSM + SRTM, global. Fair use only. */
export const OPENTOPOMAP: XyzProviderConfig = {
    sourceId: 'opentopomap',
    urlTemplate: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC BY-SA)',
    coverage: WORLD,
    maxZoom: 17,
    cacheTtlMs: THIRTY_DAYS_MS,
};

/** OpenStreetMap standard tiles; the tile usage policy requires a valid User-Agent and forbids bulk downloads. */
export const OSM_STANDARD: XyzProviderConfig = {
    sourceId: 'osm-standard',
    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors (ODbL)',
    coverage: WORLD,
    maxZoom: 19,
    cacheTtlMs: THIRTY_DAYS_MS,
};
