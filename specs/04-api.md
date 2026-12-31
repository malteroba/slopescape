# API Contract

Base path: `/api/v1`. All endpoints are `GET`, read-only and cacheable, except for those of the operator, which need an API key
([below](#post-apiv1ski-areasidlayerslayerrefresh)).
DTO types and the binary codec live in `packages/contracts` and are the single
source for both apps.

## Errors

RFC 9457 `application/problem+json`:

```json
{ "type": "https://slopescape.local/problems/region-too-large", "title": "Region too large",
  "status": 422, "detail": "Region area 812 km² exceeds limit of 400 km²." }
```

| Domain error | HTTP | type suffix |
|--------------|------|-------------|
| `InvalidBoundingBoxError` / schema validation | 400 | `invalid-bbox` |
| `UnauthorizedError` (API key missing or wrong) | 401 | `unauthorized` |
| `RegionTooLargeError` (area or longest side) | 422 | `region-too-large` |
| `SkiAreaNotFoundError` | 404 | `ski-area-not-found` |
| `MapTileNotFoundError` (outside the scheme or above the highest zoom) | 404 | `map-tile-not-found` |
| `CatalogNotReadyError` (no import yet) | 503 | `catalog-not-ready` |
| `SnowRatingsNotReadyError` (the first seconds after the start) | 503 | `snow-ratings-not-ready` |
| `ElevationDataUnavailableError` | 502 | `elevation-unavailable` |
| `TextureUnavailableError` (no source covers the region, upstream failure, unknown style) | 502 | `texture-unavailable` |
| `LayerUnavailableError` (OSM query failed after retries) | 502 | `layer-unavailable` |
| `WeatherUnavailableError` (source of the forecast or of the snow depths failed) | 502 | `weather-unavailable` |
| unexpected | 500 | `internal` |

## `GET /api/v1/ski-areas` (M3)

Search the ski-area catalog (worldwide unless limited by `SKI_CATALOG_COUNTRIES`).

| Query param | Type | Required | Description |
|-------------|------|----------|-------------|
| `q` | string, 2–100 chars | yes | Search text |
| `limit` | int 1–50 | no | Default 10 |

Response `200` (`Cache-Control: public, max-age=3600`):

```ts
interface SkiAreaSummaryDto {
  id: string;                 // stable, e.g. "osm-relation-6940815"
  name: string;               // "Damüls Mellau Faschina"
  countryCode: string;        // "AT"
  country: string;            // "Austria"
  region?: string;            // "Vorarlberg"
  locality?: string;          // "Damüls"
  otherPlaces?: { countryCode: string; country: string; region?: string }[]; // across a border: the places besides the one above
  activities: ('downhill' | 'nordic')[];
  runConvention?: 'europe' | 'north_america' | 'japan'; // colours of the run difficulties, Europe if missing
  bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number }; // render region
  isExcerpt: boolean;         // lifts or downhill runs cut off by RegionLimits, or anything of an area without any
  liftCount: number;          // operating lifts
  website?: string;           // http(s) URL
  statistics?: {              // OpenSkiData statistics (FR-SEARCH-013)
    runLengthKm: Record<string, number>; // downhill runs by difficulty, "other" without one; 3 decimals (whole metres)
    minElevationM?: number;   // whole metres
    maxElevationM?: number;
  };
  snowReliability?: SnowReliabilityDto; // missing without enough measurements nearby (FR-SNOW-003)
}
interface SnowReliabilityDto {
  // share of the days from December to March on which at least 70 % of the runs have at least 30 cm of natural snow
  snowDaysPercent: number;
  monthsPercent: [december: number, january: number, february: number, march: number];
  elevationM: number;         // 70 % of the length of the runs lie above it
}
interface SkiAreaSearchResultDto { items: SkiAreaSummaryDto[]; catalogVersion: string }
```

- `catalogVersion`: upstream build version plus import revision, e.g.
  `2026-12-10T00:50:39.588Z+r1` (the revision is bumped when the derivation changes and
  triggers a re-import).
- `snowReliability` ([ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md),
  [ADR-0056](adr/0056-snow-reliability-by-kriging.md)) is calculated in the background. Until that
  is done after a start, it is missing everywhere and `Cache-Control` is `no-cache`, here, in the list and for a single ski area.
- Errors: `400 invalid-bbox` for invalid `q`/`limit` (shared validation problem type),
  `503 catalog-not-ready` while no catalog has been imported yet.

## `GET /api/v1/ski-areas/list` (M10)

All downhill ski areas of the catalog that have runs, for the list that the frontend filters and sorts itself (FR-SEARCH-015,
[ADR-0038](adr/0038-ski-area-list-filtered-in-the-browser.md)). No parameters.

Response `200` (`Cache-Control: public, max-age=3600`):

```ts
type SkiAreaListItemDto = Pick<SkiAreaSummaryDto,
  'id' | 'name' | 'countryCode' | 'country' | 'region' | 'locality' | 'otherPlaces' | 'runConvention' | 'liftCount' | 'statistics' | 'snowReliability' | 'website'>
  & { location: [lon: number, lat: number];  // centre of the lifts, 4 decimals
      // current; missing without a suitable station, else at least one of both
      snowDepth?: { mountain?: SnowMeasurementDto; valley?: SnowMeasurementDto } };
interface SkiAreaListDto { items: SkiAreaListItemDto[]; catalogVersion: string }
```

`snowDepth` has the measurements that `GET /api/v1/ski-areas/{id}/snow-depth` gives
([ADR-0055](adr/0055-snow-depths-in-sqlite.md)), up to an hour older by the cache: `mountain` in the upper half of the elevation
range of the ski area or about at the height of its runs, `valley` below. The app does not show it yet.

Errors: `503 catalog-not-ready`.

## `GET /api/v1/base-map` (M10)

Where the images of the map of ski areas come from: `{ "tileUrl": string }` with the placeholders `{z}`, `{x}` and `{y}`, either
the path below or, with `BASE_MAP_DELIVERY=direct`, the address at EOX. `Cache-Control: no-cache`.

## `GET /api/v1/base-map/{z}/{x}/{y}.jpg` (M10)

An image (256 px, Web Mercator XYZ) of the map behind the ski areas (FR-SEARCH-017,
[ADR-0039](adr/0039-ski-area-map-with-leaflet.md)), as EOX delivers it: `image/jpeg`, `Cache-Control: public, max-age=604800`.

Errors: `400` for numbers that are not whole or negative, `404 map-tile-not-found` outside the scheme or above zoom 9,
`502 texture-unavailable` if EOX does not answer.

## `GET /api/v1/ski-areas/{id}` (M3)

Returns one `SkiAreaSummaryDto` (used for `?skiArea=` deep links), `Cache-Control: public, max-age=3600`.
Errors: `400` invalid id (1–100 chars), `404 ski-area-not-found`, `503` catalog not ready yet.

## `GET /api/v1/terrain`

| Query param | Type | Required | Description |
|-------------|------|----------|-------------|
| `bbox` | `minLon,minLat,maxLon,maxLat` | yes | WGS84 degrees |
| `maxSize` | int 16–1024 | no | Max samples per axis (default: native resolution capped by `RegionLimits.maxGridSize`) |
| `format` | int | no | Ignored by the server. The frontend sends the version of the terrain format, so that a response in an older format, still in a browser cache after an update, is not used |

Response: `200`, `Content-Type: application/vnd.slopescape.terrain`,
`Cache-Control: public, max-age=86400`, optional `ETag`. Compressed (`br`, `gzip`) when the client
accepts it; the content type is registered as compressible explicitly because mime-db does not know it.

### Binary terrain format v2 (little-endian)

| Offset | Size | Type | Content |
|--------|------|------|---------|
| 0 | 4 | ASCII | Magic `SKTR` |
| 4 | 2 | uint16 | Format version = `2` |
| 6 | 2 | uint16 | Reserved = `0` |
| 8 | 4 | uint32 | `H` = byte length of JSON header |
| 12 | H | UTF-8 | JSON header (`TerrainHeaderDto`) |
| 12+H | w·h | uint8[] | Low bytes of the residuals, row-major, row 0 = north, col 0 = west |
| 12+H+w·h | w·h | uint8[] | High bytes of the residuals, same order |

A height is `minElevation + n · heightStep` metres with an integer `n` from 0 to 65535, so it is at most half a step off
([ADR-0047](adr/0047-terrain-heights-in-steps.md)). The residual is the difference between `n` and its prediction
`west + north − north-west` from the neighbours before it (in the first row `west`, in the first column `north`, for the
first sample 0), modulo 2¹⁶, as a zigzag number (0, −1, 1, −2 … → 0, 1, 2, 3 …).

```ts
interface TerrainHeaderDto {
  bbox: { minLon: number; minLat: number; maxLon: number; maxLat: number };
  width: number;              // samples per row (west→east)
  height: number;             // rows (north→south)
  sampleLocation: 'cell-center';
  minElevation: number;       // lowest height of the grid, metres; the heights are counted from here
  maxElevation: number;
  heightStep: number;         // metres between two consecutive height values: 0.1
  verticalDatum: string;      // of the source, e.g. 'EGM2008' (GLO-30), see 05-data-sources
  noDataFill: 'zero' | 'nearest';
  source: string;             // elevation source used for the whole grid: "mapterhorn" | "copernicus-glo30"
  attribution: string;
}
```

The grid comes from one elevation source only: the first source in `ELEVATION_SOURCES` that covers
every sample of the bbox with valid data, else GLO-30 ([ADR-0022](adr/0022-finer-regional-elevation-sources.md),
[ADR-0046](adr/0046-mapterhorn-elevation.md)). `source`, `verticalDatum` and `attribution` describe that source. The grid has
fewer samples than `maxSize` where the data is coarser. `Cache-Control: public, max-age=86400`, or `max-age=600` while a
finer source cannot be read and another grid stands in for it.

`packages/contracts` exports `encodeTerrain(metadata, values): ArrayBuffer` (the header without `heightStep`) and
`decodeTerrain(buf: ArrayBuffer): { header, values: Float32Array }` with round-trip tests.
Unknown versions MUST be rejected by the decoder.

## `GET /api/v1/ski-areas/{id}/features` (M4)

Operating lifts and runs of one ski area from the OpenSkiData import
([ADR-0008](adr/0008-openskidata-import.md)), `Cache-Control: public, max-age=3600`. Response
`SkiFeatureCollectionDto` (contracts), a GeoJSON `FeatureCollection` of `LineString` /
`MultiLineString` features (areas as their outlines) plus `attribution`:

```ts
type Properties =
  | { kind: 'lift'; name?: string; ref?: string; liftType?: string; tunnel?: true;
      capacity?: number; occupancy?: number; durationS?: number; // persons/h, per chair or cabin, ride time
      heating?: boolean; bubble?: boolean; detachable?: boolean }
  | { kind: 'run'; name?: string; ref?: string; uses: string[]; difficulty?: string; tunnel?: true;
      grooming?: string; lit?: boolean; isArea: boolean };
                                   // both: `neighbour?: true` for lifts and runs of other ski areas only; those not
                                   // connected and cut by the region are left out (SKI_HIDE_CUT_NEIGHBOURS, ADR-0035)
                                   // tunnel: OpenSkiData `tunnel`, only present when true
                                   // details (FR-FEAT-008): only present when mapped
```

Errors: `400` invalid id, `404 ski-area-not-found`, `503` catalog not ready yet.

## `GET /api/v1/ski-areas/{id}/forecast` (M11)

Weather of the next seven days (FR-WEATHER-001), `Cache-Control: public, max-age=300`:

```ts
interface WeatherForecastDto {
  elevationsM: number[];           // highest and lowest point, or only one
  days: {
    date: string;                  // "2026-12-24", local to the ski area, today first
    snowfallCm: number[];          // at each of elevationsM
    rainMm: number[];              // the same, without the snow
    cloudCoverPercent?: number;    // both: means from 8:00 to 16:00
    freezingLevelM?: number;
    temperatures?: { elevationM: number; celsius: number }[]; // of the free air, the same means; the lowest first, two at least, linear in between
  }[];
  updatedAt: string;               // ISO 8601
  provider: { name: string; url: string }; // to be named and linked next to the data
}
```

Errors: `400` invalid id, `404 ski-area-not-found`, `502 weather-unavailable`, `503` catalog not ready yet.

## `GET /api/v1/ski-areas/{id}/snow-depth` (M11)

Measured snow depths nearby (FR-WEATHER-002, [ADR-0043](adr/0043-weather-from-several-sources.md)),
`Cache-Control: public, max-age=300`:

```ts
interface SnowDepthDto {
  measurements: {                  // the one that stands for the ski area, on the mountain if possible, then one in the valley; may be empty
    station: string;
    elevationM: number;
    distanceKm: number;            // from the centre of the lifts
    depthCm: number;
    measuredAt: string;            // ISO 8601
    provider: { name: string; url: string };
  }[];
}
```

The newest stored values ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)). Errors: as above; `502` only if there is no station and a network could not be
read for 54 hours, or not yet.

## `GET /api/v1/ski-areas/{id}/snow-season` (M14)

The snow depth through the season (FR-SNOW-004): this winter at the first station of `snow-depth`, with its own past winters or those of a
comparable `substitute` at most 30 km and 250 m away, whose depths differ by at most 35 % on the days measured at both. Without a
current snow depth both come from the station at most 30 km away and 250 m above or below the height of the runs that is the best in
distance and height, preferably one with a value of the last seven days. Same `Cache-Control` as `snow-depth`:

```ts
interface SnowSeasonResponseDto { season?: SnowSeasonDto } // missing without a suitable station
interface SnowStationDto {
  station: string;
  elevationM: number;
  distanceKm: number;              // from the centre of the lifts
  provider: { name: string; url: string };
}
interface SnowSeasonDto extends SnowStationDto {
  startsOn: string;                // "2026-11-01"; until October the last season
  currentCm: (number | null)[];    // until today, null without a value
  usual?: {                        // missing with too few past winters
    medianCm: number[]; lowCm: number[]; highCm: number[]; // 181 days; six of ten winters lie between low and high
    firstWinter: string;           // "2016/17"
    lastWinter: string;
    substitute?: SnowStationDto;   // where they were measured, if elsewhere
  };
}
```

Errors: `400` invalid id, `404 ski-area-not-found`, `503` catalog or `snow-ratings-not-ready` yet.

## `GET /api/v1/layers/{layer}` (M4)

Map layers from OSM via Overpass ([ADR-0011](adr/0011-map-layers.md)). `layer` is one of
`MAP_LAYER_IDS` (contracts; currently `buildings`, `landcover`, `trees`, `avalanche-barriers`, `cliffs`, `dams`, `roads`,
`peaks`, `places`, `pois`, `paths`, `bus-routes`), query `bbox=minLon,minLat,maxLon,maxLat`
(same limits as `/terrain`). Response `application/json`, `Cache-Control: public, max-age=86400`:

```ts
interface MapLayerDto<L extends MapLayerId> { layer: L; features: MapLayerFeatureDtos[L][]; attribution: string }

interface BuildingDto {
  id: string;                      // OSM element, e.g. "way/123"
  category: 'lift-station' | 'hut' | 'accommodation' | 'religious' | 'residential' | 'outbuilding' | 'other';
  shape:
    | { type: 'footprint'; ring: [lon, lat][] }                 // outer ring, not closed
    | { type: 'point'; position: [lon, lat]; bearingDeg?: number }; // lift station node; bearing of the lift
  name?: string;
  height?: number;                 // metres
  levels?: number;
}

type LandCoverDto =                // clipped to the bbox, coordinates rounded to 6 decimals
  | { id: string; type: 'area'; kind: 'forest' | 'scrub' | 'grassland' | 'rock' | 'scree' | 'glacier' | 'water';
      rings: [lon, lat][][] }      // open rings, filled even-odd (holes included)
  | { id: string; type: 'line'; kind: 'river' | 'stream'; line: [lon, lat][] };

type TreeDto =                     // coordinates rounded to 6 decimals, rows clipped to the bbox
  | { id: string; type: 'tree'; position: [lon, lat]; leafType?: 'needleleaved' | 'broadleaved'; height?: number }
  | { id: string; type: 'row'; line: [lon, lat][]; leafType?: 'needleleaved' | 'broadleaved'; height?: number };

type AvalancheBarrierDto =         // coordinates rounded to 6 decimals, lines split at the bbox edges
  { id: string; line: [lon, lat][] };

type CliffDto =                    // top edge, lower side to the right; rounded and split like barriers
  { id: string; line: [lon, lat][] };

type DamDto =                      // footprint of a dam wall, open ring; only dams lying in the bbox as a whole; rounded
  { id: string; ring: [lon, lat][] };

type RoadDto =                     // main road; structure only off the open surface; rounded and split like barriers
  { id: string; roadClass: 'motorway' | 'trunk' | 'primary' | 'secondary' | 'tertiary';
    structure?: 'tunnel' | 'gallery' | 'bridge'; line: [lon, lat][] };

type PeakDto =                     // node; name and elevation (OSM `ele`, metres) only if mapped
  { id: string; kind: 'peak' | 'saddle'; position: [lon, lat]; name?: string; elevationM?: number };

type PlaceDto =                    // named node
  { id: string; kind: 'city' | 'town' | 'village' | 'hamlet' | 'isolated_dwelling' | 'locality'; name: string;
    position: [lon, lat] };

type PoiDto =                      // node, or the centre of a mapped area; kind is the OSM tag value
  { id: string; category: 'gastronomy' | 'ski-services' | 'transport' | 'safety'; kind: string;
    position: [lon, lat]; name?: string;
    cuisines?: string[];           // gastronomy only: OSM cuisine values, main one first, lower case
    website?: string;              // gastronomy, ski services, safety: website, else contact:website, else url; http(s) URL
    phone?: string;                // gastronomy, ski services, safety: phone, else contact:phone, else contact:mobile (first value)
    outdoorSeating?: boolean;      // gastronomy only: OSM outdoor_seating=yes|no
    vegetarian?: 'only' | 'yes' | 'limited' | 'no';  // gastronomy only: OSM diet:vegetarian
    vegan?: 'only' | 'yes' | 'limited' | 'no';       // gastronomy only: OSM diet:vegan
    parkingType?: string;          // parking only: OSM parking (surface, underground, multi-storey, street_side, …)
    capacity?: number;             // parking only: spaces, when mapped as a whole number
    fee?: boolean;                 // parking only: OSM fee=yes|no
    disabledSpaces?: number;       // parking only: OSM capacity:disabled > 0
    charge?: string;               // parking only: OSM charge
    openingHours?: string;         // parking, gastronomy, ski services, safety: OSM opening_hours
    access?: string;               // parking only: OSM access, lower case
    parkRide?: boolean;            // parking only: park_ride other than no
    operator?: string;             // parking, bus stops, stations, ski services, safety: OSM operator
    network?: string;              // bus stops, stations: network:short, else network (no URLs)
    routeRefs?: string[];          // bus stops, stations: OSM route_ref split at ;
    shelter?: boolean; bench?: boolean; lit?: boolean;   // bus stops, stations: yes|no
    departuresBoard?: 'realtime' | 'timetable' | 'none'; // departures_board, passenger_information_display
    wheelchair?: 'yes' | 'limited' | 'no';    // bus stops, stations, gastronomy, ski services, safety
    email?: string;                // ski services, safety: email, else contact:email (first value)
    address?: string;              // ski services, safety: addr:street (else addr:place) housenumber, postcode city
    facebook?: string;             // ski services, safety: contact:facebook, else facebook; URL (bare page name on facebook.com)
    brand?: string;                // ski services only: OSM brand
    rentals?: string[];            // ski services only: OSM rental split at ; (lower case, `no` dropped)
    repair?: boolean;              // ski services only: OSM ski:repair=yes|no
    sports?: string[];             // ski services only: OSM sport split at ; (lower case)
    locationNote?: string;         // safety only: OSM defibrillator:location
    indoor?: boolean;              // safety only: OSM indoor=yes|no
    specialities?: string[] };     // safety only: OSM healthcare:speciality split at ; (lower case)

type PathDto =                     // minor road, track or path; structure only for residential, unclassified; rounded and split like barriers
  { id: string; pathClass: 'residential' | 'unclassified' | 'service' | 'track' | 'path' | 'footway';
    structure?: 'tunnel' | 'gallery' | 'bridge'; line: [lon, lat][] };

type BusRouteDto =                 // one direction of a bus line (OSM relation route=bus), as far as it runs through the bbox
  { id: string;                    // "relation/123"
    ref?: string; name?: string;   // OSM ref (line number), name
    from?: string; to?: string;    // OSM from, to; to else the name after "=>", "->" or "→"
    operator?: string;
    network?: string;              // network:short, else network (no URLs)
    colour?: string;               // OSM colour as #rrggbb
    stops: { id: string; position: [lon, lat] }[];  // member nodes with role stop* / platform* inside the bbox
    lines: [lon, lat][][] };       // member ways (role empty, forward, backward) clipped to the bbox, rounded
```

Errors: unknown layer / invalid bbox → 400, bbox too large → 422, Overpass unreachable after
retries → 502 (`LayerUnavailableError`). Results are cached per layer and bbox for 14 days. Each layer queries Overpass per Web Mercator z12
tile covering the bbox; tile elements are cached for 365 days and shared by overlapping regions
([ADR-0016](adr/0016-one-overpass-query-per-layer.md), [ADR-0019](adr/0019-overpass-queries-on-a-tile-grid.md));
expired features are rebuilt from them without a new query.

## `GET /api/v1/texture` (M2)

Query:

| Param | Required | Description |
|-------|----------|-------------|
| `bbox` | yes | `minLon,minLat,maxLon,maxLat` (WGS84), same limits as `/terrain` |
| `style` | no | `aerial` (default) or `topo` (OpenTopoMap) (contract: `TEXTURE_STYLES`) |
| `maxSize` | no | Longest side in px, 256–8192, capped at `MAX_TEXTURE_SIZE` (default 8192) |

The backend chooses the providers (per pixel the first base source with imagery there, see
[05 §3](05-data-sources.md#3-map-texture--m2)); the client does not pick providers.

Response `200 image/webp`: equirectangular, exactly covering `bbox`, north up; pixel
centres at `(i + 0.5) / size` (same convention as the terrain grid). Size: native
resolution of the chosen zoom level, scaled down to `maxSize`. Headers:

| Header | Content |
|--------|---------|
| `X-SlopeScape-Texture-Sources` | Comma-separated source IDs actually used, base sources in order of preference, e.g. `basemap-ortho,bavaria-ortho` |
| `X-SlopeScape-Attributions` | URI-encoded JSON `{ "onMap": string[], "about": string[] }` (`TextureAttributionsDto`, codec `encodeAttributionsHeader` / `decodeAttributionsHeader`): attributions of the sources used, split by where they have to be shown (FR-ATTR-001); `about` ends with the note of the composition (aerial: that the imagery was changed) |
| `Cache-Control` | `public, max-age=86400` |

## `POST /api/v1/ski-areas/{id}/layers/{layer}/refresh`

For the operator: loads one map layer (`layer` as in `GET /api/v1/layers/{layer}`) in the region of a ski area from Overpass again,
whatever is cached ([ADR-0058](adr/0058-api-key-for-operator-endpoints.md)). Needs `ADMIN_API_KEY` in the header `X-API-Key`; if the
variable is not set, the endpoint does not exist (`404`).

```sh
curl -X POST -H "X-API-Key: $ADMIN_API_KEY" https://<server>/api/v1/ski-areas/osm-relation-15961562/layers/buildings/refresh
```

Answers `202` without a body and loads in the background; the log says when it is done or has failed, `GET /api/v1/status` shows the
queue. Until then, and if Overpass fails, the old features are served. Browsers keep a layer for up to 24 h, so reload without
the browser cache to see the result. Neighbouring ski areas that share a tile follow when their cached features expire
(`MAP_LAYER_CACHE_DAYS`).

Errors: `400` unknown layer, `401 unauthorized`, `404 ski-area-not-found`, `503` catalog not ready yet.

## `GET /api/v1/status`

State of background work, for monitoring (no UI yet). JSON (contract: `StatusDto`),
`Cache-Control: no-store`. Counts are since the server started; endpoints are given by host only.

```jsonc
{
  "osm": {
    "queued": 12,                       // Overpass queries waiting (one runs at a time)
    "running": { "startedAt": "2026-12-12T10:00:00.000Z", "endpoint": "overpass-api.de" }, // or null; endpoint null while waiting for a paused endpoint
    "pausedEndpoints": [{ "endpoint": "overpass-api.de", "until": "2026-12-12T10:00:30.000Z", "reason": "answered 429" }],
    "completed": 40,
    "failed": 1
  }
}
```

Map-layer requests still wait for their queries (blocking); a non-blocking flow with progress in the
frontend is planned as a next step.

## `GET /api/v1/legal` (M9)

The legal pages the operator has provided in `LEGAL_DIR` (FR-MENU-002, [ADR-0034](adr/0034-operator-legal-pages.md)),
contract `LegalPagesDto`: `{ "pages": [{ "id": "legal-notice", "url": "https://example.org/impressum" }, { "id": "privacy",
"url": "/legal/privacy" }] }` (fixed order, missing pages left out). `url` is the operator's `LEGAL_NOTICE_URL` /
`PRIVACY_URL` if set, else the page rendered from `LEGAL_DIR`.
`Cache-Control: no-cache`.

## `GET /legal/{id}` (M9)

Outside `/api`: the page `legal-notice` or `privacy` as `text/html`, rendered from `<id>.md` with `marked` into a
plain page without the app's scripts (FR-MENU-003), in the app's colours, light or dark by `prefers-color-scheme` (not by
the app's appearance setting, FR-SET-006); `302` to the operator's URL if one is set. `404` (plain text)
for a missing or unknown page.
`Cache-Control: no-cache`.

## `GET /api/v1/health`

Liveness check for the Docker `HEALTHCHECK` ([09-deployment.md](09-deployment.md)): `200` with
`{ "status": "ok" }` as soon as the server listens.
