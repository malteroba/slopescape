import { BoundingBox } from '@/domain/bounding-box';
import type { XyzProviderConfig } from './xyz-map-tile-source';

const WHITE: readonly [number, number, number] = [255, 255, 255];
const BLACK: readonly [number, number, number] = [0, 0, 0];
const WORLD = BoundingBox.create(-180, -85.0511, 180, 85.0511);
/** Envelope of Austria; tiles outside the actual border come back white and trigger the fallback. */
const AUSTRIA = BoundingBox.create(9.53, 46.37, 17.17, 49.02);

/** basemap.at orthophoto, 0.3 m, Austria only. */
export const BASEMAP_ORTHO: XyzProviderConfig = {
    sourceId: 'basemap-ortho',
    urlTemplate: 'https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg',
    attribution: 'Datenquelle: https://basemap.at (CC BY 4.0)',
    attributionOnMap: true,
    coverage: AUSTRIA,
    maxZoom: 19,
    emptyTileColors: [WHITE],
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
    attributionOnMap: true,
    coverage: BAVARIA,
    maxZoom: 19,
    emptyTileColors: [WHITE],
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
    attributionOnMap: true,
    coverage: BoundingBox.create(5.95, 45.81, 10.5, 47.81),
    maxZoom: 19,
    emptyTileColors: [WHITE],
};

/** IGN BD ORTHO®, 20 cm, France (metropolitan and Corsica); Licence Ouverte Etalab 2.0. Outside France white
 * up to z15, 404 above. */
export const IGN_ORTHO: XyzProviderConfig = {
    sourceId: 'ign-ortho',
    urlTemplate: 'https://data.geopf.fr/tms/1.0.0/ORTHOIMAGERY.ORTHOPHOTOS/{z}/{x}/{y}.jpeg',
    attribution: 'IGN – BD ORTHO® (Licence Ouverte Etalab 2.0)',
    coverage: BoundingBox.create(-5.2, 41.3, 9.6, 51.1),
    maxZoom: 19,
    emptyTileColors: [WHITE],
};

/** PNOA (Instituto Geográfico Nacional), 15–25 cm, Spain; CC BY 4.0 scne.es. TMS rows count from the
 * south; transparent outside Spain (Andorra: coarse imagery). */
export const PNOA: XyzProviderConfig = {
    sourceId: 'pnoa',
    urlTemplate: 'https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg',
    attribution: 'PNOA cedido por © Instituto Geográfico Nacional (CC BY 4.0 scne.es)',
    coverage: BoundingBox.create(-18.2, 27.6, 4.4, 43.9),
    maxZoom: 19,
    emptyTileColors: [WHITE],
};

/** Orthophoto 2023 of the Autonomous Province of Bolzano – South Tyrol, 20 cm; CC0. WMS only. */
export const SOUTH_TYROL_ORTHO: XyzProviderConfig = {
    sourceId: 'south-tyrol-ortho',
    urlTemplate: `https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wms?LAYERS=Aerial-2023-RGB&FORMAT=image/jpeg&${WMS_TILE}`,
    attribution: '© Autonome Provinz Bozen – Südtirol / Provincia autonoma di Bolzano – Alto Adige, Orthofoto 2023 (CC0)',
    coverage: BoundingBox.create(10.37, 46.21, 12.5, 47.1),
    maxZoom: 19,
    emptyTileColors: [WHITE],
};

/** Ortofoto ČR (ČÚZK), 12.5–25 cm, Czechia; open data CC BY 4.0 since 2023. WMS only, transparent outside Czechia. */
export const CUZK_ORTHO: XyzProviderConfig = {
    sourceId: 'cuzk-ortho',
    urlTemplate: `https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer?LAYERS=0&FORMAT=image/png&TRANSPARENT=TRUE&${WMS_TILE}`,
    attribution: '© ČÚZK, Ortofoto ČR (CC BY 4.0)',
    coverage: BoundingBox.create(12.09, 48.55, 18.86, 51.06),
    maxZoom: 19,
    emptyTileColors: [WHITE],
};

/**
 * Orthophoto of Baden-Württemberg (LGL, DOP20), 20 cm; Datenlizenz Deutschland – Namensnennung 2.0, which asks for the
 * year the data was retrieved. WMS only; PNG, transparent outside Baden-Württemberg.
 */
export const BADEN_WUERTTEMBERG_ORTHO: XyzProviderConfig = {
    sourceId: 'bw-ortho',
    urlTemplate: `https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C?LAYERS=IMAGES_DOP_20_RGB&FORMAT=image/png&TRANSPARENT=TRUE&${WMS_TILE}`,
    attribution:
        'LGL-BW (2026) Datenlizenz Deutschland – Namensnennung – Version 2.0 (https://www.govdata.de/dl-de/by-2-0), https://www.lgl-bw.de',
    coverage: BoundingBox.create(7.5, 47.5, 10.5, 49.8),
    maxZoom: 19,
};

/** Ortofotomozaika SR (GKÚ Bratislava, NLC), 15–25 cm, Slovakia; CC BY 4.0. WMS only; PNG, because JPEG
 * leaves white slivers along the border (areas too small to be recognised as empty). */
export const ZBGIS_ORTHO: XyzProviderConfig = {
    sourceId: 'zbgis-ortho',
    urlTemplate: `https://zbgisws.skgeodesy.sk/zbgis_ortofoto_wms/service.svc/get?LAYERS=1&FORMAT=image/png&TRANSPARENT=TRUE&${WMS_TILE}`,
    attribution: '© GKÚ Bratislava, NLC, Ortofotomozaika SR (CC BY 4.0)',
    coverage: BoundingBox.create(16.83, 47.73, 22.57, 49.62),
    maxZoom: 19,
};

/**
 * Orthophoto of Poland (GUGiK, Geoportal), 25 cm and better; free for any use (Prawo geodezyjne i kartograficzne,
 * art. 40a(2)(1)(e)). WMS only. The imagery reaches beyond the border and ends in a black band, then white.
 */
export const GUGIK_ORTHO: XyzProviderConfig = {
    sourceId: 'gugik-ortho',
    urlTemplate: `https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution?LAYERS=Raster&FORMAT=image/jpeg&${WMS_TILE}`,
    attribution: 'Ortofotomapa: Główny Urząd Geodezji i Kartografii (GUGiK), https://www.geoportal.gov.pl',
    coverage: BoundingBox.create(14.1, 49.0, 24.2, 54.9),
    maxZoom: 19,
    emptyTileColors: [WHITE, BLACK],
};

/**
 * USGS Imagery Only (The National Map; mostly NAIP), contiguous United States, served up to z16 (~1.8 m at 40° N);
 * public domain. Outside the United States white up to z12, transparent or 404 above.
 */
export const USGS_IMAGERY: XyzProviderConfig = {
    sourceId: 'usgs-imagery',
    urlTemplate: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Map services and data available from U.S. Geological Survey, National Geospatial Program',
    coverage: BoundingBox.create(-124.8, 24.4, -66.9, 49.4),
    maxZoom: 16,
    emptyTileColors: [WHITE],
};

/** The same service for Alaska; a source of its own so that regions in Canada are not requested from it. */
export const USGS_IMAGERY_ALASKA: XyzProviderConfig = {
    ...USGS_IMAGERY,
    sourceId: 'usgs-imagery-alaska',
    coverage: BoundingBox.create(-170, 51, -129.9, 71.5),
};

/**
 * Seamless photo of the Geospatial Information Authority of Japan (GSI), orthophotos from z14, a Landsat 8 mosaic below;
 * PDL 1.0 (compatible with CC BY 4.0): source with a link to the tile list, notice of changes, and the extra credit for
 * the Landsat mosaic. 404 outside Japan. The box ends east of Korea.
 */
export const GSI_ORTHO: XyzProviderConfig = {
    sourceId: 'gsi-ortho',
    urlTemplate: 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg',
    attribution:
        '国土地理院 地理院タイル (GSI Japan, https://maps.gsi.go.jp/development/ichiran.html), データソース：Landsat8画像（GSI,TSIC,GEO Grid/AIST）, Landsat8画像（courtesy of the U.S. Geological Survey）, 海底地形（GEBCO）',
    coverage: BoundingBox.create(129.5, 30, 146, 45.6),
    maxZoom: 18,
};

/** EOX Sentinel-2 cloudless 2016, ~10 m, global. Later vintages are CC BY-NC-SA and must not be used. */
export const S2CLOUDLESS_2016: XyzProviderConfig = {
    sourceId: 's2cloudless-2016',
    urlTemplate: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    attribution:
        'EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) (CC BY 4.0)',
    coverage: WORLD,
    maxZoom: 15,
};

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * EOX Terrain Light, relief map from OSM and elevation data, global: the map behind the ski areas (FR-SEARCH-017). Free to
 * use with attribution in the lower right corner of the map. `maxZoom` is our limit: the map enlarges the tiles beyond it,
 * and it bounds the cached tiles (≈ 0.3 GB on disk around all ski areas, ≈ 3.5 GB for the whole world).
 */
export const TERRAIN_LIGHT: XyzProviderConfig = {
    sourceId: 'eox-terrain-light',
    urlTemplate: 'https://tiles.maps.eox.at/wmts/1.0.0/terrain-light_3857/default/g/{z}/{y}/{x}.jpg',
    attribution: 'Terrain Light: Data © OpenStreetMap contributors and others, Rendering © EOX (https://maps.eox.at)',
    attributionOnMap: true,
    coverage: WORLD,
    maxZoom: 9,
    // visitors wait for a whole screen of tiles
    maxConcurrentRequests: 6,
    cacheTtlMs: THIRTY_DAYS_MS,
};

/** OpenTopoMap, topographic map rendered from OSM + SRTM, global. Run by volunteers, who ask not to strain the server: one request at a time. */
export const OPENTOPOMAP: XyzProviderConfig = {
    sourceId: 'opentopomap',
    urlTemplate: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC BY-SA 3.0)',
    attributionOnMap: true,
    coverage: WORLD,
    maxZoom: 17,
    maxConcurrentRequests: 1,
    cacheTtlMs: THIRTY_DAYS_MS,
};
