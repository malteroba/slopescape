import { BoundingBox } from '@/domain/bounding-box';
import type { XyzProviderConfig } from './xyz-map-tile-source';

const WHITE: readonly [number, number, number] = [255, 255, 255];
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
    emptyTileColor: WHITE,
};

/** Envelope of Bavaria. */
const BAVARIA = BoundingBox.create(8.97, 47.26, 13.85, 50.57);

/**
 * Bavarian orthophoto (Bayerische Vermessungsverwaltung, open data, 20–40 cm), WMTS layer `by_dop` in the `smerc`
 * tile matrix set (z 0–19). Transparent outside Bavaria.
 */
export const BAVARIA_ORTHO: XyzProviderConfig = {
    sourceId: 'bavaria-ortho',
    urlTemplate: 'https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}',
    attribution:
        '© Datenquellen: Bayerische Vermessungsverwaltung, Europäische Union, enthält Copernicus Sentinel-2 Daten 2018, verarbeitet durch das Bundesamt für Kartographie und Geodäsie (BKG) (CC BY 4.0)',
    coverage: BAVARIA,
    maxZoom: 19,
    emptyTileColor: WHITE,
};

/** WMS GetMap parameters for one 256 px tile in EPSG:3857 (`{bbox}` is filled per tile). */
const WMS_TILE = 'SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:3857&WIDTH=256&HEIGHT=256&BBOX={bbox}';

/**
 * swisstopo SWISSIMAGE, 10–25 cm, Switzerland and Liechtenstein; OGD, free, source must be named. Outside Switzerland
 * the layer holds coarse imagery (~10 m) instead of none, so it comes after the other orthophotos.
 */
export const SWISSIMAGE: XyzProviderConfig = {
    sourceId: 'swissimage',
    urlTemplate: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
    attribution: '© swisstopo (SWISSIMAGE)',
    coverage: BoundingBox.create(5.95, 45.81, 10.5, 47.81),
    maxZoom: 19,
    emptyTileColor: WHITE,
};

/** IGN BD ORTHO®, 20 cm, France (metropolitan and Corsica); Licence Ouverte Etalab 2.0. Outside France white
 * up to z15, 404 above. */
export const IGN_ORTHO: XyzProviderConfig = {
    sourceId: 'ign-ortho',
    urlTemplate: 'https://data.geopf.fr/tms/1.0.0/ORTHOIMAGERY.ORTHOPHOTOS/{z}/{x}/{y}.jpeg',
    attribution: 'IGN – BD ORTHO® (Licence Ouverte Etalab 2.0)',
    coverage: BoundingBox.create(-5.2, 41.3, 9.6, 51.1),
    maxZoom: 19,
    emptyTileColor: WHITE,
};

/** PNOA (Instituto Geográfico Nacional), 15–25 cm, Spain; CC BY 4.0 scne.es. TMS rows count from the
 * south; transparent outside Spain (Andorra: coarse imagery). */
export const PNOA: XyzProviderConfig = {
    sourceId: 'pnoa',
    urlTemplate: 'https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg',
    attribution: 'PNOA cedido por © Instituto Geográfico Nacional (CC BY 4.0 scne.es)',
    coverage: BoundingBox.create(-18.2, 27.6, 4.4, 43.9),
    maxZoom: 19,
    emptyTileColor: WHITE,
};

/** Orthophoto 2023 of the Autonomous Province of Bolzano – South Tyrol, 20 cm; CC BY 4.0. WMS only. */
export const SOUTH_TYROL_ORTHO: XyzProviderConfig = {
    sourceId: 'south-tyrol-ortho',
    urlTemplate: `https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wms?LAYERS=Aerial-2023-RGB&FORMAT=image/jpeg&${WMS_TILE}`,
    attribution: '© Autonome Provinz Bozen – Südtirol / Provincia autonoma di Bolzano – Alto Adige, Orthofoto 2023 (CC BY 4.0)',
    coverage: BoundingBox.create(10.37, 46.21, 12.5, 47.1),
    maxZoom: 19,
    emptyTileColor: WHITE,
};

/** Ortofoto ČR (ČÚZK), 12.5–25 cm, Czechia; open data CC BY 4.0 since 2023. WMS only, transparent outside Czechia. */
export const CUZK_ORTHO: XyzProviderConfig = {
    sourceId: 'cuzk-ortho',
    urlTemplate: `https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer?LAYERS=0&FORMAT=image/png&TRANSPARENT=TRUE&${WMS_TILE}`,
    attribution: '© ČÚZK, Ortofoto ČR (CC BY 4.0)',
    coverage: BoundingBox.create(12.09, 48.55, 18.86, 51.06),
    maxZoom: 19,
    emptyTileColor: WHITE,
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
