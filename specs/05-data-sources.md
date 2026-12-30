# Data Sources

Only free and openly licensed data is used (NFR-DATA-001).

## Contents

- [1. Copernicus DEM GLO-30 (elevation) — M1](#1-copernicus-dem-glo-30-elevation--m1)
- [1a. Mapterhorn (elevation, merged national models) — M7](#1a-mapterhorn-elevation-merged-national-models--m7)
  - [Finished terrain grids (all elevation sources)](#finished-terrain-grids-all-elevation-sources)
- [2. OpenStreetMap via Overpass API (map layers) — M4](#2-openstreetmap-via-overpass-api-map-layers--m4)
  - [Buildings (implemented)](#buildings-implemented)
  - [Land cover (implemented, M5)](#land-cover-implemented-m5)
  - [Single trees (implemented, M5)](#single-trees-implemented-m5)
  - [Avalanche barriers (implemented, M5)](#avalanche-barriers-implemented-m5)
  - [Roads (implemented, M8)](#roads-implemented-m8)
  - [Peaks, places, points of interest, paths (M6)](#peaks-places-points-of-interest-paths-m6)
  - [Cliffs (implemented, M5)](#cliffs-implemented-m5)
  - [Dams (implemented, M8)](#dams-implemented-m8)
  - [OSM extracts (Geofabrik) for the tile cache](#osm-extracts-geofabrik-for-the-tile-cache)
- [3. Map Texture — M2](#3-map-texture--m2)
  - [A. Raster tile providers (XYZ / WMTS, Web Mercator)](#a-raster-tile-providers-xyz--wmts-web-mercator)
  - [B. Generated textures (no external tile provider)](#b-generated-textures-no-external-tile-provider)
  - [Texture pipeline (raster providers)](#texture-pipeline-raster-providers)
  - [M2 Selection (decided)](#m2-selection-decided)
- [4. OpenSkiData (ski areas, lifts, runs) — M3/M4](#4-openskidata-ski-areas-lifts-runs--m3m4)
- [5. Weather — M11](#5-weather--m11)
  - [Forecast: Open-Meteo](#forecast-open-meteo)
  - [Measured snow depth](#measured-snow-depth)
- [Default Region](#default-region)

## 1. Copernicus DEM GLO-30 (elevation) — M1

| Property | Value |
|----------|-------|
| Provider | Copernicus Programme (EU/ESA), hosted by AWS Open Data |
| Bucket | `s3://copernicus-dem-30m/` (eu-central-1), public, no credentials |
| HTTPS | `https://copernicus-dem-30m.s3.amazonaws.com/<name>/<name>.tif` |
| Tile naming | `Copernicus_DSM_COG_10_{N\|S}{lat:02}_00_{E\|W}{lon:03}_00_DEM` (south-west corner, floor of coordinate) |
| Example | `Copernicus_DSM_COG_10_N47_00_E009_00_DEM` covers lat 47–48°, lon 9–10° |
| Format | Cloud Optimized GeoTIFF, Float32, DEFLATE + predictor 3, internal 1024² tiles, overviews (½, ¼, ⅛) |
| Size | 3600 × 3600 px for lat 0–50° (1″ spacing); longitude spacing grows above 50° (see readme) |
| Vertical datum | EGM2008 geoid, metres |
| Horizontal CRS | WGS84 (EPSG:4326) |
| Tile list | `https://copernicus-dem-30m.s3.amazonaws.com/tileList.txt` |
| Docs | `https://copernicus-dem-30m.s3.amazonaws.com/readme.html` |

**Important notes**

- The dataset is a **Digital Surface Model** (includes vegetation and buildings).
  Forests appear as slight bumps; acceptable for this project.
- Ocean areas have **no tile** → treat missing tiles (HTTP 404/403) as elevation 0 m.
- 25 land tiles in and around Armenia and Azerbaijan are not public in GLO-30 (compared with the tile list of GLO-90,
  2026-12-29). They answer like open sea, so the adapter yields 0 m there as well. This only shows while Mapterhorn, which
  has heights there, cannot be read; there is no fallback to GLO-90 ([open-questions.md](open-questions.md) R27).
- The east and south shared rows/columns were removed in the COG version. The adapter
  MUST derive pixel geometry from the GeoTIFF's geo-transform (`ModelTiepoint` /
  `ModelPixelScale`, raster type) instead of hard-coding it. The tiles are `RasterPixelIsPoint`: the tie point is
  the **centre** of the north-west pixel, so a tile reaches half a pixel (≈ 10 m × 15 m in the Alps) west and
  north of its degree square and ends as much short of its east and south edges, where the neighbouring tile takes over.
- Cache: whole-tile download is ~20–50 MB. M1 decision: cache **full tiles** on disk via
  `BlobCache` (simple, region-independent, small number of tiles per resort; enables
  offline restarts). Missing tiles (404/403) are cached as an **empty marker** so they
  are not requested again and yield elevation 0 m. A download that gets no data for 30 s is
  given up; transient failures are repeated twice (NFR-RESIL-001).
- Reading: the cached file is opened with `GeoTIFF.fromSource` and a small blob-backed
  source (`blob.slice().arrayBuffer()`), because `fromBlob` needs the browser-only
  `FileReader`; `readRasters({ window })` reads only the required window. HTTP range
  requests / overview selection MAY be added later if full-tile downloads become a problem.

**Licence / attribution** (must be shown in the UI, FR-ATTR-001):

> © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under
> COPERNICUS by the European Union and ESA; all rights reserved.

Short UI form: “Elevation: Copernicus DEM GLO-30 © DLR e.V. 2010–2014 and © Airbus
Defence and Space GmbH 2014–2018, provided under COPERNICUS by the EU and ESA”.

## 1a. Mapterhorn (elevation, merged national models) — M7

First source, in front of GLO-30 ([ADR-0046](adr/0046-mapterhorn-elevation.md)): the best open elevation models of many
countries, merged into one worldwide tile set. Replaces the BEV ALS-DTM, which it contains.

| Property | Value |
|----------|-------|
| Provider | [Mapterhorn](https://mapterhorn.com/), open-source project ([source code](https://github.com/mapterhorn/mapterhorn)), no guaranteed availability |
| Tiles | `MAPTERHORN_URL`, default `https://tiles.mapterhorn.com`, `/{z}/{x}/{y}.webp`, Web Mercator XYZ; TileJSON at `/tilejson.json` |
| Example | `https://tiles.mapterhorn.com/13/4322/2871.webp` (Damüls) |
| Format | Lossless WebP, 512 × 512 px, Terrarium encoding: `red · 256 + green + blue / 256 − 32768` metres |
| Coverage | z 0–12 worldwide (GLO-30 where nothing finer is known), z 13–17 only where finer data exists, otherwise HTTP 404 |
| Pixel size | at 47° N: z 12 ≈ 13 m, z 13 ≈ 6.5 m, z 14 ≈ 3.3 m; heights rounded to 0.5 m at z 12 and 0.25 m at z 13 |
| Resolution of the sources | 0.5–2 m e.g. Austria, Switzerland, France, Spain, Bavaria, Norway, Sweden, Slovenia, Slovakia, New Zealand, USA (partly 10 m); 2–10 m Italy, 2 m most of Canada; 30 m (GLO-30) e.g. Chile, Argentina, Turkey, Bulgaria, South Korea, China ([list](https://download.mapterhorn.com/attribution.json)) |
| Seams | Blended by Mapterhorn where two sources meet |
| Vertical datum | Heights of the national models as they are, no common reference: header value `verticalDatum: "national height systems"` |
| Limits | No rate limit at present; for bulk downloads the PMTiles archives (`https://download.mapterhorn.com/`) are asked for |

**Notes**

- Zoom: the coarsest one whose pixels are at most as large as the spacing of the target grid. If tiles are missing there, the
  tiles of the next lower zoom fill them, down to z 12. Where only coarser data exists, the grid gets fewer samples.
- Tiles are cached as `mapterhorn/{z}/{x}/{y}.webp` for `TERRAIN_CACHE_DAYS`, because Mapterhorn replaces them under the
  same URL; missing tiles (404) as empty entries. At most 8 requests at a time, 2 attempts of 8 s each.
- Errors other than 404 surface as `ElevationDataUnavailableError`; the use case then falls back (see below).
- **Japan is excluded** (box 122–154° E, 20–46° N, which otherwise only holds GLO-30 areas): its data stems from the
  Geospatial Information Authority (GSI), which Mapterhorn uses with an approval under the Survey Act (R 8JHs 131).
  Whether an app that serves these heights needs [an approval of its own](https://www.gsi.go.jp/LAW/2930-index.html) is
  not clarified (NFR-DATA-001). Japan stays on GLO-30.

**Licence / attribution** (FR-ATTR-001), read 2026-12-24: the [FAQ](https://mapterhorn.com/faq/) allows commercial and
non-commercial use of the tile server, caching and self-hosting, and Mapterhorn adds no licence of its own. The sources keep
theirs (CC BY 4.0, CC0, Licence Ouverte 2.0, dl-de, OGL, US public domain, Copernicus and similar; none with a non-commercial
or share-alike clause). For their credits a link to the [list of sources](https://mapterhorn.com/attribution) is enough. We show
„© Mapterhorn and its sources, https://mapterhorn.com/attribution“.

### Finished terrain grids (all elevation sources)

`GetTerrainUseCase` caches each finished grid (after reading, reprojecting and resampling) under
`terrain/v<version>/<source id>/<bbox>_<width>x<height>.f32` for `TERRAIN_CACHE_DAYS` (default 30, ADR-0018); the
version (`GRID_VERSION`) goes up when a source yields other heights than before or the format changes. The key names the
requested size. Content: one byte no-data fill, three bytes padding, width and height as Uint16, then the Float32 samples. The
cached grid of the first source in the priority order wins; a finer source is only cached when it covered the region.

If a source **cannot be read** (network, HTTP error), its expired grid is served if there is one, otherwise the next source
answers. Such a provisional grid is cached under `terrain/v<version>/provisional/…` and in the browser for 10 minutes only;
then the failed source is asked again.
The file is stored compressed (`.f32.zst`, [ADR-0036](adr/0036-compressed-cache-entries.md)).

## 2. OpenStreetMap via Overpass API (map layers) — M4

Lifts and pistes come from the OpenSkiData import (§4, [ADR-0008](adr/0008-openskidata-import.md)).
Overpass is used only for layers OpenSkiData does not cover.

| Property | Value |
|----------|-------|
| Endpoint | `OVERPASS_URLS` (comma list, tried in order); default `https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter` |
| Licence | ODbL 1.0 – attribution “© OpenStreetMap contributors” |
| Usage policy | Max ~10 000 queries/day, ≤ 2 concurrent (policy); SlopeScape runs **one request at a time** over all endpoints (status checks included); send a descriptive `User-Agent`; cache results (NFR-CACHE-002); one query per map layer and Web Mercator z12 tile, each response cached on its own for 365 days (`osm/<layer id>-<selectors hash>/12/<x>/<y>.json`, [ADR-0027](adr/0027-osm-cache-folders-named-by-layer.md)), so overlapping regions share them; layer features per region for 14 days ([ADR-0016](adr/0016-one-overpass-query-per-layer.md), [ADR-0019](adr/0019-overpass-queries-on-a-tile-grid.md)); concurrent requests share one query |
| Reliability | Frequently returns HTTP 502/504 "at capacity" (observed repeatedly during research); broken mirrors may answer 200 with an HTML error page. **Slot check:** before each query the endpoint's `/api/status` (path `…/interpreter` → `…/status`) is read; `N slots available now` (N ≥ 1) or `Rate limit: 0` → query; `Slot available after: …, in S seconds` → the endpoint pauses for min(S) + 1 s like after a 429 (mirror meanwhile); missing/unreadable status → query anyway. 502/503/504: retry the same endpoint after 2 s, 5 s, 15 s (± 50 % jitter), then the next mirror. Network error, non-JSON body or `runtime error` remark: next mirror at once. **429: the endpoint is not asked again for max(30 s, `Retry-After`)**; meanwhile the next mirror is used; if all endpoints pause, the query waits for the first one to resume (≤ 120 s in total, otherwise it fails). Other 4xx: fail without asking mirrors. All endpoints failed → `LayerUnavailableError` (HTTP 502) (NFR-RESIL-001). |

The OSM selectors of every layer are in the sections below. Query of one layer and tile (bbox order for Overpass is
`south,west,north,east`), here with one of the selectors of `pois`:

```
[out:json][timeout:50];
(
  node["amenity"="restaurant"](47.28,9.84,47.34,9.93);
  way["amenity"="restaurant"](47.28,9.84,47.34,9.93);
);
out geom;
```

### Buildings (implemented)

`OverpassElementSource` (port `OsmElementSource`, endpoints `OVERPASS_URLS`, one query at a time, 429 pause, mirror fallback)
runs the selectors of one `MapLayerDefinition` as one `out geom` query; the buildings layer selects
`way/relation[building]`, `node/way[aerialway=station]` and `way[aerialway]` (lift lines, for the
direction of station nodes). Relations use their `outer` rings; only closed rings are kept.

Classification (`classifyBuilding`, first match wins):

| Category | Tags |
|----------|------|
| `lift-station` | `aerialway=station`, `building=transportation\|train_station`; also an `other` building with a station node inside or ≤ 15 m away |
| `hut` | `amenity=restaurant\|bar\|cafe\|fast_food\|pub\|biergarten`, `tourism=alpine_hut\|wilderness_hut`, `building=hut\|cabin` |
| `accommodation` | `tourism=hotel\|guest_house\|apartment\|hostel\|chalet\|motel`, `building=hotel` |
| `religious` | `building=chapel\|church\|cathedral\|shrine\|temple`, `amenity=place_of_worship` |
| `residential` | `building=house\|detached\|semidetached_house\|apartments\|chalet\|farm\|residential\|terrace\|bungalow` |
| `outbuilding` | `building=shed\|garage\|garages\|service\|roof\|barn\|farm_auxiliary\|carport\|stable\|cowshed` |
| `other` | everything else |

`height` (m, `ft`/`'` converted, 0 < h ≤ 1000) and `building:levels` (0 < n ≤ 200) are passed on
when usable. Station nodes without a building become `point` shapes with the bearing of the
nearest lift line.

### Land cover (implemented, M5)

The `landcover` layer selects `way/relation` per tag below and `way[waterway=river|stream]`.
Only `type=multipolygon` relations are used; their member ways are joined into closed rings
(`assembleRings`, unclosed chains dropped) and combined even-odd, so inner/outer roles are not
needed. Areas are clipped to the bbox (Sutherland–Hodgman), lines split at its edges
(Liang–Barsky); waterways with `tunnel=culvert|yes` are skipped.

| Kind | Tags (`natural` wins over `landuse`) |
|------|------|
| `forest` | `natural=wood`, `landuse=forest` |
| `scrub` | `natural=scrub\|heath` |
| `grassland` | `natural=grassland`, `landuse=meadow\|grass` |
| `rock` | `natural=bare_rock` |
| `scree` | `natural=scree\|shingle` |
| `glacier` | `natural=glacier` |
| `water` | `natural=water`, `landuse=reservoir\|basin`, `waterway=riverbank` |
| `river` / `stream` (lines) | `waterway=river\|stream` |

Damüls-Mellau: ~2 700 features, 3.6 MB JSON (1 MB gzip), cold ~40 s (Overpass), then cached.

### Single trees (implemented, M5)

The `trees` layer selects `node[natural=tree]` (inside the bbox) and `way[natural=tree_row]`
(split at the bbox edges like waterways). `leaf_type=needleleaved|broadleaved` is passed on
(other values dropped), `height` is parsed like for buildings. Damüls-Mellau: ~56 trees and
28 rows.

### Avalanche barriers (implemented, M5)

The `avalanche-barriers` layer selects ways with `fence=avalanche` (only together with
`barrier=fence`), `man_made=avalanche_protection` or any `avalanche_protection=*` and splits them
at the bbox edges. Nodes tagged `man_made=avalanche_protection` and avalanche galleries
(`tunnel=avalanche_protector`) are ignored. OSM carries no height or construction type for
them, so all barriers look alike. Damüls-Mellau (2026): 330 `fence=avalanche`, 18
`man_made=avalanche_protection`, 1 `avalanche_protection=snow_bridge` way; 3–192 m long, ~11.6 km
in total.

### Roads (implemented, M8)

The `roads` layer (FR-FEAT-014) selects ways with `highway=motorway`, `trunk`, `primary`,
`secondary`, `tertiary` and their `*_link` ramps (counted as their class) and splits them at the bbox
edges. Tunnels (`tunnel=*` except `no`) and galleries (`tunnel=avalanche_protector`, `gallery` or `covered`, or
`covered=yes` without a tunnel) are marked with `structure` (FR-FEAT-022), passages through buildings
(`tunnel=building_passage`) dropped. Bridges (`bridge=*` except `no`) are marked too (FR-FEAT-024); a roofed one counts as a gallery. Minor roads come from the `paths` layer (below); the frontend shows its `residential`,
`unclassified` and `service` roads with the main roads. Obertauern (2026): 39 pieces, all `primary` (the Radstädter Tauern pass road).

### Peaks, places, points of interest, paths (M6)

One extract import fills them all. The frontend shows peaks, places, points of interest and minor roads; tracks and
paths are not shown yet.

- `peaks` (FR-FEAT-015): nodes `natural=peak` / `saddle` with `name` and `ele` (metres; values in
  feet or above 9000 m are dropped).
- `places` (FR-FEAT-016): named nodes `place=city` … `locality`; unnamed places are dropped.
  `locality` covers named alps, cirques and fields, useful for orientation in ski areas.
- `pois` (FR-FEAT-017): nodes and ways in four categories; `kind` is the tag value, a way is given
  by the centre of its extent, `access=private` / `no` is dropped.
  - gastronomy: `amenity=restaurant`, `cafe`, `bar`, `pub`, `fast_food`, `biergarten`,
    `tourism=alpine_hut`, `wilderness_hut`
  - ski services: `shop=ski`, `amenity=ski_rental`, `ski_school`
  - transport: `amenity=parking`, `fuel`, `highway=bus_stop`, `railway=station`
  - safety: `emergency=mountain_rescue`, `defibrillator`, `amenity=first_aid`, `doctors`, `pharmacy`

  Not loaded: accommodation (`tourism=hotel`, … ; Ski Arlberg ~700) and information
  (`tourism=information` includes every guidepost; Ski Arlberg ~780). Huts and restaurants with an
  outline also appear in `buildings`; the frontend hovers the POI on that building (FR-FEAT-008).
  An element tagged as restaurant and `tourism=alpine_hut` is a hut (`kind=alpine_hut`). Gastronomy keeps
  `cuisine` as `cuisines` (split at `;`, lower case, main one first), `opening_hours`, the website (`website`, else
  `contact:website`, else `url`; first value, `https://` added to a bare host, other values dropped), the phone
  (`phone`, else `contact:phone`, else `contact:mobile`; first value), `outdoor_seating`, `wheelchair`,
  `diet:vegetarian` and `diet:vegan` (of 521 in the cache: website 260, phone 212, opening hours 164, terrace 85,
  wheelchair 59, vegetarian 40). In the four ski areas of the OSM
  cache, 516 restaurants (huts, cafés, bars included): 210 of 211 mapped as a way are a building, 293 of 305
  points lie in one; 193 tell nothing more than `Restaurant`, 116 have `cuisine=regional`.
  Ski services keep `opening_hours`, the website and phone (as for gastronomy), `email` / `contact:email`, the
  address (`addr:street` or `addr:place`, `addr:housenumber`, `addr:postcode`, `addr:city` as one line),
  `contact:facebook` / `facebook` (a bare page name becomes a facebook.com URL), `brand`, `operator`, `rental` (split
  at `;`), `ski:repair`, `sport` (split at `;`) and `wheelchair`. In the OSM cache (Obertauern, 2026-12-17) only 6
  (4 ski schools, 1 shop, 1 rental): all with address, `contact:email`, `contact:phone` and `contact:website`, 3 with
  `contact:facebook`, 2 with `rental` and `ski:repair`, 2 with `opening_hours`.
  Safety keeps opening hours, contact, address, `operator` and `wheelchair` like the ski services, and
  `defibrillator:location`, `indoor` and `healthcare:speciality` (split at `;`). Of about 6,600 doctors and 7,000 pharmacies
  in the OSM cache (2026-12-20), about a third have a phone number, a quarter a website; a third have no contact,
  address or opening hours at all.
  Parking keeps `parking` as `parkingType` (lower case), a whole-number `capacity`, `fee=yes|no` as `fee`,
  `capacity:disabled`, `charge`, `opening_hours`, `access`, `park_ride` and `operator`. Bus stops and stations keep
  `operator`, `network:short` / `network`, `route_ref`, `shelter`, `bench`, `lit`, `departures_board` /
  `passenger_information_display` and `wheelchair` (of 585 bus stops: shelter 372, bench 354, lit 228, operator 150,
  network 130, departures board 94, `route_ref` 1; lines are in route relations, see the `bus-routes` layer).
  In the same cache: 585 bus stops (mostly one node per direction, 354 names), 3 train stations (Bezau, Langen,
  St. Anton), 616 parking lots, of them about 100 along the road (`parking=street_side`, …, left out by the
  frontend); of the others, 44 have a capacity and 185 a fee tag.
- `paths` (FR-FEAT-018): ways `highway=residential`, `unclassified`, `service`, `track`, `path`,
  `footway`, split at the bbox edges; `service=parking_aisle` and `driveway` are dropped. Tunnels and
  galleries are marked as for roads for `residential` and `unclassified` and dropped for the other classes: those of
  `service` roads are mostly rescue tunnels (Arlberg: 10 km beside the road tunnel) and garages.
- `bus-routes` (FR-FEAT-020): relations `route=bus` (one per direction; `disused=yes` dropped) with `ref`, `name`,
  `from`, `to` (else the name after `=>`), `operator`, `network:short` / `network`, `colour`; stops are member nodes
  with a role `stop…` or `platform…` (PTv2) inside the bbox, lines the member ways with an empty role (or `forward`,
  `backward` of older routes) clipped to it; stops in the route's order. Routes are cached per tile only as far as they run through it
  ([ADR-0031](adr/0031-route-relations-cut-to-tiles.md)). Bus stops of the `pois` layer rarely carry `route_ref`
  (1 of 585 in the OSM cache), so the lines come from these relations.

Counts in the bbox (Austria extract, 2026-12): Obertauern 46 peaks/saddles, 24 places, ~130 POIs,
673 path ways (~15 000 points); Ski Arlberg 563, 210, ~700, 4 650 (~94 000 points). Paths are the only
large one of the four, about the size of the runs.

### Cliffs (implemented, M5)

The `cliffs` layer selects `way[natural=cliff]` and splits them at the bbox edges. By OSM
convention the way runs along the top edge with the lower side to the right. Cliffs carry almost no
further tags (no height, no rock type), so the height is derived from the DEM in the frontend.
Boulders need no extra data: they are placed in the `rock` / `scree` areas of the `landcover`
layer. Not used: `natural=stone` (only a few nodes), `natural=arete` / `ridge` (lines on the DEM
crest). Damüls-Mellau (2026): 95 cliff ways, 230 `bare_rock`, 262 `scree`, 16 `shingle` areas.

### Dams (implemented, M8)

The elevation data can be older than a dam. Beauregard (Valgrisenche, way/130854449) was cut down by 52 m from 2011 to 2015 but still
stands at its old height there, and OSM has no height for it; `CUT_DOWN_M` in the frontend's `dam-walls.ts` corrects its crown.

The `dams` layer (FR-FEAT-025) selects ways and multipolygon relations with `waterway=dam` and keeps those with a footprint
that lies in the bbox as a whole. Dams mapped as a line are left out (OSM says nothing about their width), and so are
embankments: `dam:type` or `dam` naming earth, rock fill or an embankment, or a `material` such as `earth`. `height` and `ele`
are not used, as `height` counts from the foundation and `ele` is given for the crown or the foot. Kaprun (2026): the Limbergsperre (120 m)
and, south of the ski area's region, both dams of the Mooserboden (107 and 112 m), all with a footprint.

### OSM extracts (Geofabrik) for the tile cache

The Overpass tile cache can be filled offline from a regional extract ([ADR-0020](adr/0020-osm-tile-cache-from-extracts.md)),
run on a developer machine and copied to the server.

| Property | Value |
|----------|-------|
| Source | Geofabrik `https://download.geofabrik.de/<region>-latest.osm.pbf` with boundary `<region>.poly`; any local `.osm.pbf` with a `.poly` next to it |
| Licence | ODbL 1.0 (OpenStreetMap contributors), same attribution as Overpass |
| Updates | Geofabrik daily; we download on demand (file kept in `OSM_EXTRACT_DIR`, delete to refresh), monthly is enough |
| Processing | osmium-tool: `tags-filter` with the layer selectors (keeps referenced objects for geometry), `export -f geojsonseq` with ways as lines and multipolygon relations as areas; mapped to Overpass-like elements (relation rings → `outer`/`inner` members). Selectors of relations alone (routes, e.g. `route=bus`) go through `tags-filter` and `add-locations-to-ways --keep-member-nodes -f opl` instead, read as relations with node and way members like Overpass `out geom` ([ADR-0031](adr/0031-route-relations-cut-to-tiles.md)) |
| Progress | Every log line carries the time since the start (`[m:ss]`); logged: download every 10 % (every 200 MB without a size), end of filtering, every 500 000 elements read, and the writing per layer (`n/total`) |
| Coverage | Only z12 tiles that a ski area of the catalog needs and that lie completely inside the `.poly` boundary are written (also empty ones); boundary tiles stay with Overpass |
| Not covered | Relations that are neither multipolygons nor routes (e.g. `type=building`) are not exported by osmium and are missing compared to Overpass |

## 3. Map Texture — M2

Texture sources are pluggable (backend port `MapTileSource`, frontend port
`TextureRepository`); several can be offered and switched. Probed endpoints were
reachable on 2026-12-10.

### A. Raster tile providers (XYZ / WMTS, Web Mercator)

One generic adapter `XyzMapTileSource` (URL template + coverage + max zoom + attribution,
configs in `adapters/out/xyz/map-tile-providers.ts`) covers all of them.

| ID | Provider / URL template | Content | Resolution | Licence / policy | Coverage |
|----|-------------------------|---------|------------|------------------|----------|
| ~~`osm-standard`~~ | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | OSM standard map | z ≤ 19 | [Tile usage policy](https://operations.osmfoundation.org/policies/tiles/) allows only tiles a user is viewing and forbids scans of wide areas at z ≥ 14; a texture loads all tiles of a region at once | **Removed** (2026-12-20) |
| `opentopomap` | `https://tile.opentopomap.org/{z}/{x}/{y}.png` | Topographic map, contours, **baked-in hillshade** | z ≤ 17 | CC BY-SA 3.0, embedding allowed, no mass downloads ([about](https://opentopomap.org/about)) | global |
| ~~`opensnowmap`~~ | `https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png` | Transparent piste + lift overlay | z ≤ 18 | CC BY-SA (OSM data) | **Removed** (FR-TEX-005 withdrawn): runs and lifts are 3D vector geometry |
| ~~`opensnowmap` base~~ | `https://tiles.opensnowmap.org/base_snow_map/…` | White winter base map | – | **Not usable**: only served with an `opensnowmap.org` referer (otherwise redirect to an "access denied" tile) | – |
| `s2cloudless-2016` | `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg` | Sentinel-2 satellite mosaic (summer) | ~10 m (z ≤ 15 useful) | **CC BY 4.0** (2016 vintage); 2018+ vintages CC BY-NC-SA | global |
| `eox-terrain-light` | `https://tiles.maps.eox.at/wmts/1.0.0/terrain-light_3857/default/g/{z}/{y}/{x}.jpg` | Light relief map from OpenStreetMap and elevation data, without names; **only for the map of ski areas** (FR-SEARCH-017), not a texture | z ≤ 9 used | Free with attribution in the lower right corner of the map: “Terrain Light { Data © OpenStreetMap contributors and others, Rendering © EOX }” with links ([capabilities](https://tiles.maps.eox.at/wmts/1.0.0/WMTSCapabilities.xml), read 2026-12-23); no guaranteed availability | global |
| `basemap-ortho` | `https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg` | Orthophoto (aerial, summer) | **~0.3 m** (z ≤ 19) | CC BY 4.0, “Datenquelle: basemap.at” as a link to basemap.at | **Austria only** |
| `bavaria-ortho` | `https://wmtsod1.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}` (WMTS `by_dop`, tile matrix set `smerc`) | Orthophoto (aerial) of the Bayerische Vermessungsverwaltung | 20–40 cm (z ≤ 19) | CC BY 4.0, “© Datenquellen: Bayerische Vermessungsverwaltung, Europäische Union, enthält Copernicus Sentinel-2 Daten 2018, verarbeitet durch das Bundesamt für Kartographie und Geodäsie (BKG)” ([usage notes](https://www.geodaten.bayern.de/odd/m/3/pdf/WMTS_Nutzungshinweise.pdf), free, embedding allowed) | **Bavaria only** |
| `south-tyrol-ortho` | WMS `https://geoservices.buergernetz.bz.it/mapproxy/p_bz-Orthoimagery/wms`, layer `Aerial-2023-RGB` | Orthophoto 2023, Autonomous Province of Bolzano | 20 cm | CC0 (data.civis.bz.it) | **South Tyrol only** (white outside) |
| `ign-ortho` | `https://data.geopf.fr/tms/1.0.0/ORTHOIMAGERY.ORTHOPHOTOS/{z}/{x}/{y}.jpeg` | IGN BD ORTHO® | 20 cm (z ≤ 19) | Licence Ouverte Etalab 2.0 | **France** (white outside up to z15, 404 above) |
| `cuzk-ortho` | WMS `https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer`, layer `0` | Ortofoto ČR (ČÚZK) | 12.5–25 cm | CC BY 4.0 (open data since 07/2023) | **Czechia** (transparent outside) |
| `pnoa` | `https://tms-pnoa-ma.idee.es/1.0.0/pnoa-ma/{z}/{x}/{-y}.jpeg` (TMS) | PNOA máxima actualidad (IGN España) | 15–25 cm (z ≤ 19) | CC BY 4.0 scne.es | **Spain** (transparent outside; Andorra coarse) |
| `swissimage` | `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg` | swisstopo SWISSIMAGE | 10–25 cm (z ≤ 19) | OGD, free, source must be named; fair-use request limits | **Switzerland, Liechtenstein**; coarse (~10 m) imagery around it, so last of the orthophotos |
| `bw-ortho` | WMS `https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C`, layer `IMAGES_DOP_20_RGB` | LGL Baden-Württemberg DOP20 | 20 cm | [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0), “LGL-BW (year of retrieval) Datenlizenz Deutschland - Namensnennung - Version 2.0, www.lgl-bw.de” | **Baden-Württemberg** (transparent outside) |
| `zbgis-ortho` | WMS `https://zbgisws.skgeodesy.sk/zbgis_ortofoto_wms/service.svc/get`, layer `1` | Ortofotomozaika SR (GKÚ, NLC) | 15–25 cm | CC BY 4.0 (WMS capabilities) | **Slovakia** (transparent outside); faint GKÚ watermark |
| `gugik-ortho` | WMS `https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMS/StandardResolution`, layer `Raster` | Ortofotomapa (GUGiK, Geoportal) | ≤ 25 cm | Free of charge, any use ([Geoportal](https://www.geoportal.gov.pl/pl/dane/ortofotomapa-orto/); Prawo geodezyjne i kartograficzne art. 40a(2)(1)(e)); source named | **Poland** (black band beyond the border, then white) |
| `usgs-imagery`, `usgs-imagery-alaska` | `https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}` | USGS The National Map, Imagery Only (mostly NAIP) | z ≤ 16 (~1.8 m at 40° N) | [Public domain](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map), acknowledgement requested | **USA**: contiguous states and Alaska as two sources, so that Canada is not requested (white up to z12, transparent or 404 above) |
| `gsi-ortho` | `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg` | GSI seamless photo; Landsat 8 mosaic at z 9–13 | z ≤ 18 | [GSI content terms](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html) = PDL 1.0 (copying, adaptation, commercial use; compatible with CC BY 4.0): source with link to the [tile list](https://maps.gsi.go.jp/development/ichiran.html), notice of changes, extra credit for Landsat/GEBCO. Listed there as “usable with source credit only” (no survey-act application) | **Japan** (404 outside) |
| `basemap-gelaende` | `https://mapsneu.wien.gv.at/basemap/bmapgelaende/grau/google3857/{z}/{y}/{x}.jpeg` | Terrain/hillshade map | z ≤ 17 | CC BY 4.0 | Austria only |

**Country borders on the map of ski areas** (FR-SEARCH-017) are a file shipped with the app,
`apps/frontend/src/assets/country-borders.json`; nothing is requested at runtime. Source: Overture Maps, theme `divisions`,
type `division_boundary`, release 2026-12-16.0 (`https://overturemaps-us-west-2.s3.amazonaws.com/release/2026-12-16.0/theme=divisions/type=division_boundary/`),
whose country borders all come from OpenStreetMap. Licence: ODbL, “© OpenStreetMap contributors”
([terms](https://docs.overturemaps.org/attribution/), read 2026-12-26); naming Overture is optional. The attribution of the
map already names OpenStreetMap. Made from the rows with `subtype = country` and `class = land` (no borders at sea; disputed ones
included, drawn alike): lines merged, simplified (Douglas-Peucker) to 0.0007° within 0.5° of longitude and 0.35° of latitude
of a ski area and to 0.01° elsewhere, stored as differences in steps of 0.001° (`decodeBorders`).

Provider templates take `{z}`, `{x}`, `{y}`, `{-y}` (TMS rows from the south) or, for WMS GetMap, `{bbox}` (tile
extent in EPSG:3857 metres; the template asks for `CRS=EPSG:3857&WIDTH=256&HEIGHT=256`). Further open orthophotos
are one base source each ([ADR-0033](adr/0033-aerial-mosaic-per-pixel.md)). Candidates not yet added (checked
2026-12-18, licence or service still to verify): Valle d'Aosta (Ortofoto 2024, CC BY), Trentino, Lombardia, Piemonte,
Veneto (regional WMS); Slovenia (GURS DOF025, CC BY, official tiles only via a third-party cache); Québec (CC BY 4.0,
WMS) and Ontario (Open Government Licence – Ontario); New Zealand (LINZ, needs an API key); Finland (MML orthophoto, CC BY 4.0, needs an API key); Norway and Sweden (no open orthophoto service,
Sentinel-2 stays).

Notes:
- Imagery and topo maps are **summer** images (green meadows, no snow). Free winter imagery
  is not readily available as tiles.
- Maps with baked-in hillshade (OpenTopoMap) look doubly shaded under 3D lighting; reduce
  light intensity or prefer maps without hillshade.
- OpenTopoMap and EOX Terrain Light tiles are cached for 30 days (`MAP_TILE_CACHE_DAYS`), those of the other providers until the cache is cleaned up (`CACHE_CLEANUP_DAYS`, 90 days).

**Licence check (2026-12-20).** The terms of every provider in use were read at the source. All orthophoto providers and
Sentinel-2 cloudless 2016 allow caching, processing and commercial use. What the terms ask for:

- Link or fixed wording: basemap.at, GSI, LGL-BW; the UI turns URLs, “CC BY” and “OpenStreetMap contributors” in the
  attributions into links (`DomAttributionView`).
- Notice of changes (CC BY, dl-de/by, PDL): the aerial composition carries the note “Aerial imagery reprojected and
  combined by SlopeScape”, sent with the attributions.
- Moderate use: swisstopo (fair use) and OpenTopoMap (no mass downloads); hence the cache and ≤ 2
  parallel requests per provider over all users, for OpenTopoMap one at a time, for EOX Terrain Light 6, as visitors wait for them (`maxConcurrentRequests`; measured
  2026-12-20: about 40 ms per tile, so a cold region of 500 tiles takes about 20 s).
- Place of the credit (`attributionOnMap` per provider, FR-ATTR-001): on the map for OpenTopoMap (“clearly visible”),
  Bavaria (“with every display on screen”), swisstopo (“attached to digital representations”) and basemap.at, and for
  all data from OpenStreetMap (attribution guidelines). The terms of the others name no place (CC BY: “any reasonable
  manner”; dl-de/by, PDL 1.0, Licence Ouverte, Copernicus) or ask for no credit (CC0, USGS, GUGiK): About dialog.

### B. Generated textures (no external tile provider)

| ID | Source | Description |
|----|--------|-------------|
| `hypsometric` | DEM | Colour by elevation (M1 default, vertex colours). |
| `slope` | DEM | Colour by slope angle in classes from `rendering-style.json` (`terrain.slopeColors`, default 5° steps from 10° to 45°). Computed in frontend domain. |
| ~~`osm-rendered`~~ | OSM vector data (Overpass) | Idea of M2, realised in M5 as the land cover drawn in the browser (texture mode `landcover`, [ADR-0012](adr/0012-client-side-land-cover-texture.md)); water, runs and lifts are 3D layers instead. |

The texture mode `temperature` (FR-TEX-008) colours the terrain by its height and the forecast of [Open-Meteo](#forecast-open-meteo).

### Texture pipeline (raster providers)

1. Pick the highest zoom `z ≤ maxZoom` at which the bbox fits into `maxSize` px (default
   `MAX_TEXTURE_SIZE` 8192 on the longer side; the frontend asks for at most 8192 px on desktops whose
   GPU accepts it, 2048 px on phones; WebGL2 guarantees ≥ 4096).
2. Fetch covering tiles (≤ 2 parallel per provider, OpenTopoMap 1, `User-Agent` from `TILE_USER_AGENT`,
   cached under `map-tiles/{sourceId}/{z}/{x}/{y}`; 404/204 cached as empty).
   Each attempt ends after 10 s, transient failures are repeated twice (NFR-RESIL-001). If a tile still fails, there is
   no texture, and the tiles that still wait are not requested; those already loaded stay cached for the next attempt.
3. Stitch and **reproject** Web Mercator → equirectangular bbox grid (bilinear on
   premultiplied alpha, pixel centres at `(i + 0.5) / size`). Decoding the tiles and this step run for one texture at a
   time over all users, as they take several hundred megabytes; the downloads of step 2 do not wait.
4. Encode as WebP (sharp, quality 85), cache under `textures/…` (`TEXTURE_CACHE_DAYS`, default 30) and serve via
   `GET /api/v1/texture`.

Default region at z15 ≈ 9 × 14 tiles (~3.3 m/px at 47° N) → 2330 × 3608 px texture
(measured: cold ≈ 6 s, warm < 10 ms; ~1.5 MB WebP). With `maxSize` 8192 (desktop) the same region is
taken at z16 ≈ 18 × 28 tiles (~1.6 m/px) → 4660 × 7217 px: four times the tiles, so a cold render takes about
four times as long (reproject ≈ 1 s, WebP encode ≈ 5 s on top of the downloads); warm it is served from the cache.

### M2 Selection (decided)

| Texture mode | Composition |
|---------------------|-------------|
| **Terrain** (default since M5) | Land cover from OSM on the ground from the DEM, drawn in the browser (FR-FEAT-009) |
| **Aerial** (only with `?texture=aerial`) | `basemap-ortho`, `bavaria-ortho`, `bw-ortho`, `south-tyrol-ortho`, `ign-ortho`, `cuzk-ortho`, `zbgis-ortho`, `gugik-ortho`, `pnoa`, `usgs-imagery`, `usgs-imagery-alaska`, `gsi-ortho`, `swissimage`, `s2cloudless-2016`, combined per pixel (see below) |
| **OpenTopoMap** (only with `?texture=topo`) | `opentopomap`, unmodified |
| **Slope angle** | Generated from DEM in the frontend domain |
| **Temperature** (M11) | Air temperature by height from the forecast, over the land cover |
| **Elevation** (only with `?texture=elevation`) | Hypsometric vertex colours (M1) |

Coverage is a property of each provider configuration (an envelope bbox). `GetTextureUseCase`
combines the base sources per pixel ([ADR-0033](adr/0033-aerial-mosaic-per-pixel.md)): every pixel comes
from the first source in the list with imagery there, so a region on a border (Fellhorn/Kanzelwand:
Kleinwalsertal + Oberstdorf) gets basemap.at in Austria, the Bavarian orthophoto in Bavaria and Sentinel-2
only where neither has imagery. The zoom is chosen for the finest source; coarser sources are read at
their own `maxZoom` and scaled up. A source requests only tiles that intersect its coverage and that
cover pixels still transparent (plus one tile pixel, the reach of the bilinear sampling); sources are
skipped once the image is opaque. Only sources that delivered tiles are listed in
`X-SlopeScape-Texture-Sources` and the attributions; the cache stores that list next to the texture
(`textures/….webp.json`). The attribution text itself is taken from the current provider configuration,
so corrections also reach cached textures.

"No imagery" detection: basemap.at, South Tyrol, IGN (up to z15) and USGS (up to z12) answer HTTP 200
with **white** outside their country, Poland with a **black** band and then white, the others with
transparency or 404. The orthophotos are configured with `emptyTileColors` (white, for Poland also black;
none for Baden-Württemberg and Slovakia, requested as transparent PNG because JPEG left white slivers
along the border, and for GSI): white areas (± 2) that touch the tile edge and cover at least 1 % of the
tile become transparent, plus 2 px around them (the JPEG fringe where the imagery ends, measured 1–2 px
at basemap.at); uniformly white tiles count as missing. Snow inside the photo stays (checked: Hintertux
glacier, Fellhorn). Measured 2026-12-18 with real tiles: Fellhorn/Kanzelwand = basemap.at + Bavaria
without a seam line; Zermatt = SWISSIMAGE (Cervinia side coarse: no Italian source yet); Baqueira = IGN +
PNOA; Gröden = South Tyrol; Špindlerův Mlýn = ČÚZK + GUGiK (Polish side). Measured 2026-12-20: Kasprowy
Wierch = Slovakia + Poland; Vail = USGS; Hakuba = GSI; Whistler = Sentinel-2.

## 4. OpenSkiData (ski areas, lifts, runs) — M3/M4

Daily build of OSM winter-sports data clustered into ski areas and merged with Skimap.org
([openskidata.org](https://openskidata.org), data behind OpenSkiMap.org). See
[ADR-0008](adr/0008-openskidata-import.md).

| Property | Value |
|----------|-------|
| Files | `https://tiles.openskimap.org/geojson/ski_areas.geojson` (≈ 21 MB), `…/lifts.geojson` (≈ 122 MB), `…/runs.geojson` (≈ 880 MB); served compressed |
| Build info | `https://tiles.openskimap.org/metadata.json` – build time, OSM timestamp, counts, file sizes. Check before downloading. |
| Schema | npm package [`openskidata-format`](https://www.npmjs.com/package/openskidata-format) (types only; may be used in the adapter) |
| Licence | ODbL 1.0 |
| Attribution | “© OpenStreetMap contributors, OpenSkiMap.org / OpenSkiData, Skimap.org” |
| Terms | Automated download **at most once per day**. Direct use of the vector tiles is **not** permitted. Formats are not stable → validate with zod. |

**Relevant ski-area properties:** `id` (content hash, unstable), `name`, `status`
(`operating`, …), `activities`, `places[]` (`iso3166_1Alpha2`, `localized.en.{country,region,locality}`),
`sources[]` (`{type: 'openstreetmap', id: 'relation/6940815'}`, `{type: 'skimap.org', id: 2700}`),
`viewportHint` (`center`, `bearing`, `rotatedWidthMeters`, `rotatedHeightMeters`), `statistics`.
Geometry is a Point (~74 %), Polygon or MultiPolygon – **not** a usable extent.

**Lifts/runs** carry `properties.skiAreas[]` (embedded ski-area features with `properties.id`),
which is how the import computes each area's extent.

**Import pipeline** (`ImportSkiDataUseCase`):
1. Fetch `metadata.json`; version = `run.finishedAt` + `+r<IMPORT_REVISION>`; skip if this
   version was already imported.
2. Stream `ski_areas.geojson`; keep named, `operating` areas with a known country, worldwide by
   default (import revision 9) or only those in `SKI_CATALOG_COUNTRIES`. Changing the list alone does
   not trigger a re-import; it applies from the next build. Indoor ski halls are left out (see below).
3. Stream `lifts.geojson` and `runs.geojson`; for every feature referencing a kept area, extend
   that area's extent (lifts additionally: core extent, anchor, lift count). Per-area feature
   lists follow in M4.
4. Compute `region` with `deriveRegionBox` (full extent → lift core → anchor cut), grow it by connected
   ski areas (import revision 11, [ADR-0035](adr/0035-connected-ski-areas.md)); assign stable
   IDs; write the catalog atomically via `BlobCache`; swap the in-memory index.

**Implementation notes (M3a)**
- The files are newline-delimited (one feature per line) and parsed line by line.
- Raw files are cached gzip-compressed per build under `CACHE_DIR/openskidata/` (≈ 340 MB), so a
  re-import with a new import revision needs no download.
- `PeriodicImportScheduler` runs at start-up and every `SKI_IMPORT_INTERVAL_HOURS` (default 6;
  the metadata check keeps downloads to at most one per build); `SKI_IMPORT_ENABLED=false`
  disables it. Manual run: `npm run import:skidata -w apps/backend`.
- A failed import keeps the previous catalog; an unreadable/outdated stored catalog is
  treated as missing.
- ≈ 1 380 areas have a degenerate `viewportHint` (zero size); it is ignored.
- OpenSkiData turns piste route relations into runs including their lift members (e.g. the
  "Tauernrunde" in Obertauern: 16 runs without difficulty, each exactly along a lift).
  `GetSkiAreaFeaturesUseCase` drops such runs (domain `withoutRunsAlongLifts`): line runs without
  difficulty with ≥ 90 % of their length within 15 m of a lift. Runs with a difficulty and areas are
  always kept.
- Runs keep OpenSkiData's `tunnel` flag (from OSM `tunnel=*` on the piste way), e.g. the
  Wäldeletunnel and a section of run 23 "Giebler Eck" in Damüls. The frontend must not drape them on
  the surface (import revision 4).
- Lifts keep the `tunnel` flag as well (import revision 7), e.g. the funicular Gletscherexpress in the Pitztal.
  It is set per OSM way: many funiculars are split into tunnel and surface pieces, others are tagged as a whole.
- Details for the feature info (FR-FEAT-008, import revision 5): lifts keep `capacity`, `occupancy`,
  `duration` (stored as `durationS`), `heating`, `bubble` and `detachable`; runs keep `grooming` and `lit`.
  `null` values are left out.
- Number of lifts and website of the ski areas (FR-SEARCH-013, import revision 8): operating lifts assigned to the area,
  the pieces of a funicular or railway of the same name counted once; the first valid http(s) URL of `websites`.
- Indoor ski halls are left out (FR-SEARCH-024, import revision 15): neither OpenSkiData nor, for most of them, OpenStreetMap marks them as
  indoor, so `domain/indoor-ski-halls.ts` lists them by hand (34 in the build of 2026-12-30). To add one, take the ID from the
  URL (`?skiArea=`) and those of its other sources.
- Places (FR-SEARCH-015, import revision 12): OpenSkiData repeats places; the one named most often (in an imported
  country) is the main one, the others are kept as `otherPlaces`. At borders OpenSkiData also combines a country with the
  region of the other one (`Bavaria, Austria`); of two countries with the same region in one ski area, the one that has
  it more often in the whole build is right (`RegionCountries`).
- Downhill ski areas without any run length (build of 2026-12-22: about 760 of 4,950 operating ones, e.g. sightseeing
  gondolas or places without mapped runs) are not in the list of ski areas (FR-SEARCH-015); the search finds them.
- Height of the runs (FR-SNOW-001, import revision 13): `runElevationM`, the height above which 70 % of the length of the downhill
  runs lie ([ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md)), from the heights of the run geometry.
- Run convention (FR-FEAT-003, import revision 10): `properties.runConvention` (`europe`, `north_america`, `japan`); other
  values are left out. Build of 2026-12-19: 3 440 / 1 763 / 530 named operating areas.
- Ski-area statistics (FR-SEARCH-013, import revision 6): from `properties.statistics` the length of the
  downhill runs by difficulty (`runs.byActivity.downhill.byDifficulty.*.lengthInKm`, only > 0) and
  `minElevation`/`maxElevation` (only both). Counts are not used: OpenSkiData counts OSM pieces, not runs
  (Obertauern: 153 "easy"). Of 5 730 named operating areas (2026-12-13) 1 627 have no downhill lengths and
  459 no elevation; the frontend computes those figures from the loaded lifts and runs.

Measured on the build of 2026-12-10: 3 108 catalog entries (named, operating, European);
import ≈ 1 min incl. download; search 2–10 ms. 45 entries exceed 400 km² (e.g. Dolomiti
Superski, Ski amadé, Les 3 Vallées, Portes du Soleil) and are reduced, usually
to the lifts. Only those with lifts or downhill runs cut off, or without any, count as an excerpt (FR-SEARCH-005, import
revision 14): 28 of the 51 above the limit worldwide (build of 2026-12-29); the others miss at most runs of
other kinds, mostly cross-country trails, e.g. Silbersattel Steinach with trails across the Thuringian Forest.

Worldwide (build of 2026-12-19, cached raw files, same machine): 5 730 entries instead of 3 112; import
30 s instead of 28 s, peak memory 412 MB instead of 352 MB, `skidata/` 172 MB instead of 111 MB.

Known search limitation: digits do not match number words ("les 3 vallees" does not find
"Les Trois Vallées"; "trois vallees" does).

## 5. Weather — M11

The forecast is read when a ski area is looked at and kept in memory, a failure for 30 s ([ADR-0043](adr/0043-weather-from-several-sources.md)); measured snow
depths are read regularly into the database ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)). Two attempts, 8 s each (DWD 30 s);
the archives of past winters, which run in the background, get more time and mostly three attempts.

### Forecast: Open-Meteo

| Property | Value |
|----------|-------|
| Endpoint | `OPEN_METEO_URL` + `/v1/forecast`, no key; `daily=snowfall_sum,rain_sum,showers_sum` (rain does not include showers there), `hourly=cloud_cover,freezing_level_height` and `temperature_…hPa`, `geopotential_height_…hPa` at 1000, 925, 850, 800 and 700 hPa (about 100 to 3,000 m, FR-TEX-008), one location per elevation |
| Licence | CC BY 4.0, link next to the data ([licence](https://open-meteo.com/en/licence), read 2026-12-24) |
| Terms | Free for non-commercial use, less than 10,000 calls a day, 5,000 an hour, 600 a minute; donations are fine, advertising and subscriptions are commercial ([terms](https://open-meteo.com/en/terms), read 2026-12-24). Every location counts as a call, with more than ten variables as a tenth of a call for each variable: 1.5 for our 15, so three for a ski area with two elevations. The `freezing_level_height` of ICON was 300 to 800 m above the 0 °C of its own temperatures on cold days (Damüls, 2026-12-30; that of GFS within about 100 m on most), so the texture uses the temperatures only. HTTP 429 beyond, also for others behind the same IP address |

**Budget** (NFR-RESIL-002): at most 500 calls a minute, 4,500 an hour and `OPEN_METEO_MAX_CALLS_PER_DAY` (9,000) in 24 h.
After an HTTP 429 no calls for a minute, doubled after each further one in a row up to an hour. Forecasts are kept for 2 h.

### Measured snow depth

Read every three hours or once a day into the database, from which the app shows them ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)), with one
request at a time to each network (NFR-RESIL-002).

Terms read at the operators on 2026-12-24.

| `SNOW_DEPTH_SOURCES` | Network | API, how it is read | Licence |
|----|---------|-----|---------|
| `slf` | SLF, Switzerland: IMIS stations (30 min) and study plots (daily) | `https://measurement-api.slf.ch/public/api/{imis,study-plot}/measurements`, all stations at once, every 3 h | CC BY 4.0, link to slf.ch; not to be asked for every request of our visitors ([terms](https://www.slf.ch/en/services-and-products/slf-data-service)) |
| `meteoswiss` | SwissMetNet (hourly) | `https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn`, CSV per station, `htoauths` (cm), every 3 h | CC BY |
| `geosphere` | GeoSphere Austria, TAWES (10 min) | `https://dataset.api.hub.geosphere.at/v1/station/current/tawes-v1-10min`, `SCHNEE` (cm), all stations at once, every 3 h | CC BY 4.0; [5 requests a second, 240 an hour](https://dataset.api.hub.geosphere.at/v1/docs/user-guide/request-limit.html) |
| `avalanche-report` | Avalanche warning services, see below | `https://static.avalanche.report/eaws_weather_stations/linea.geojson.gz`, `HS` in metres, unchecked raw data, one file, every 3 h | see below; fair use, own User-Agent |
| `meteotrentino` | Observers of the province of Trento (daily) | `https://dati.meteotrentino.it/service.asmx/{listaCampiNeve,tuttiUltimiRilieviNeve}`, XML, places in UTM 32 (`utmlat` is the easting), every 3 h | CC BY 4.0 ([dataset](https://dati.trentino.it)) |
| `dwd` | Precipitation stations of the Deutscher Wetterdienst (daily) | `https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/more_precip/recent`, ZIP per station, `SH_TAG` (cm), published a day later, once a day | CC BY 4.0 ([terms](https://www.dwd.de/DE/service/rechtliche_hinweise/rechtliche_hinweise_node.html)) |
| `meteo-france` | Observers in the mountains, mostly of ski areas (daily) | `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/OBS/NIVOSE/nivo_<year>.csv.gz`, `ht_neige` (m), one file up to the day before, once a day | Licence Ouverte 2.0 ([dataset](https://www.data.gouv.fr/datasets/archive-reseau-nivo-meteorologique)) |
| `snotel` | USDA NRCS SNOTEL, western USA and Alaska (hourly) | `https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1`, inches and feet, local standard time, 100 stations a request, every 3 h | US public domain |
| `smhi` | Swedish weather service (daily, 6:00 UTC) | `https://opendata-download-metobs.smhi.se/api/version/1.0/parameter/8`: stations from `….json`, then `/station/<id>/period/latest-day/data.csv` for each open one, in metres, once a day; no answer for all stations at once | CC BY 4.0, SMHI to be named, changes to be stated, only through the documented interfaces, no more downloads than needed ([terms](https://www.smhi.se/data/om-smhis-data/villkor-for-anvandning), read 2026-12-29) |
| `chmi` | Czech weather service ČHMÚ (daily, 6:00 UTC) | `https://opendata.chmi.cz/meteorology/climate`: open stations and their newest file from the listing of `recent/data/daily/`, those with snow depths from the listing of `historical_csv/data/daily/snow/`, places from `historical/metadata/meta1.json`; then for each station `dly-<id>-<month>.json` with all elements of the month up to the day before (`SCE`, cm, about 35 KB), once a day | CC BY 4.0 ([ČHMÚ](https://www.chmi.cz/o-chmu/produkty-a-sluzby/data-a-vyhodnoceni), read 2026-12-29) |
| `meteohub` | MeteoHub of Agenzia ItaliaMeteo: the automatic stations of the Italian regions (every 10 to 60 min) | `https://meteohub.agenziaitaliameteo.it/api/observations?q=reftime:>=…,<=…;product:B13013;license:CCBY_COMPLIANT`, all stations at once with their values of the last 6 h in metres, every 3 h; once for each station a request with `stationDetails=true` for its elevation (`B07030`). Without an account only about the last week is given. Stations have no id, so theirs is network, latitude and longitude. Elevations that are missing (20 stations, mostly in Lombardy) or wrong (Veneto) are from the Copernicus DEM. The stations of South Tyrol are left out, `avalanche-report` has them | CC BY 4.0 for each network, by `/api/datasets?licenceSpecs=true` (read 2026-12-29), which also names whom to credit |
| `met-norway` | Norwegian weather service (daily, 6:00 UTC), only with `MET_NORWAY_CLIENT_ID` ([how to get one](10-configuration.md#client-id-of-met-norway)) | Frost API, `https://frost.met.no`: stations from `/sources/v0.jsonld`, `surface_snow_thickness` in cm from `/observations/v0.jsonld?referencetime=latest`, 100 stations a request, once a day; the client ID is the user of HTTP Basic, without a password. `-1` = no snow, `-3` = could not be measured, quality codes 0 to 4 | NLOD and CC BY 4.0, to be named as “MET Norway” ([licence](https://www.met.no/en/free-meteorological-data/Licensing-and-crediting)); at most one request a second on average, large ones split, a client ID with a valid email address ([terms](https://frost.met.no/termsofuse2.html), both read 2026-12-29). An ID from the website opens the free data only |

The values are stored under the operator's id of the station ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)): its code or number, for
avalanche.report the `id` of the feature (`shortName` for Salzburg and Styria, whose ids change within the hour), for Météo-France `geo_id_wmo` (`geo_id_wigos` is empty in some rows).

The server imports past winters from the archives and reads them again after each winter, `ehyd`, `chmi` and `arpa-lombardia` only with a new edition. Every 30
days it asks six of them for their edition (ADR-0055, checked 2026-12-28):

| Archive | Edition |
|----|-----|
| `ehyd` | highest `fileto` and `ftime` of the files with snow depths in the list of stations (2023, written on 2026-04-24) |
| `dwd` | last day in the names of the files in `historical/` (2025-12-31) |
| `meteo-france` | years in the names of the files in the listing (1950–2024 and 2025–2026) |
| `meteoswiss` | newest `updated` of the files `…_d_historical.csv` of the first 100 stations of each dataset, from `https://data.geo.admin.ch/api/stac/v1/collections/<dataset>/items?limit=100` (2026-02-19) |
| `chmi` | newest date of the files `…-SCE.csv` in the listing (2026-09-05, with values up to 2025-12-31) |
| `arpa-lombardia` | last day with values in the newest dataset (2026-02-28) |

The files of `geosphere`, `slf`, `snotel`, `ghcn-daily`, `smhi`, `met-norway` and `avalanche-report` grow every day, `meteotrentino` does not tell. How the archives are read:

| `SNOW_DEPTH_ARCHIVES` | Archive, how it is read | Licence |
|----|-----|---------|
| `geosphere` | `https://dataset.api.hub.geosphere.at/v1/station/historical/klima-v2-1d`, checked daily values at 6:00 UTC, `sh_manu` (observer), else `sh` (sensor), since the winter 2026/27 only `sh` where there is a sensor, cm, -1 = no snow; a year of all stations a request | CC BY 4.0 |
| `slf` | `https://measurement-data.slf.ch`, two files with all values of all stations, renewed every day: `/imis/data/daily_snow_values/daily_snow.csv` (automatic stations, 0:00 UTC, about 55 MB) and `/study-plot/data/all-stations.csv` (observers, 6:00 UTC, about 90 MB), read line by line; `HS` in cm, down to -5 = no snow (sensor error), lower values are left out; stations, also closed ones, from the `stations.csv` of each | CC BY 4.0 |
| `dwd` | `https://opendata.dwd.de/climate_environment/CDC/observations_germany/climate/daily/more_precip`, up to two ZIPs per station, also of closed ones, found through the listings of the folders: `historical/` (checked, up to the end of a year), then `recent/` (last 500 days) for the days after it; `SH_TAG` in cm, 6:00 UTC, -999 = no value | CC BY 4.0 |
| `meteo-france` | `https://meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/QUOT/`, checked daily values of the climatological stations, up to two files per department (`Q_73_previous-1950-2024_autres-parametres.csv.gz` and `Q_73_latest-2025-2026_…`; the years change every January, so the names are read from the listing), 31 departments with mountains, about 160 MB in all, read line by line; `NEIGETOT06` in cm, 6:00 UTC, empty = no value, values of quality code 2 (doubtful) are left out. The number of the current values comes from `geo_id_wigos` in `nivo_<year>.csv.gz`, which holds the number of the archive | Licence Ouverte 2.0 ([dataset](https://www.data.gouv.fr/datasets/donnees-climatologiques-de-base-quotidiennes), read 2026-12-28) |
| `meteoswiss` | `https://data.geo.admin.ch`, automatic stations (`ch.meteoschweiz.ogd-smn`, `htoautd0`) and observers at the precipitation stations (`ch.meteoschweiz.ogd-nime`, `hto000d0`), cm at 6:00 UTC, empty = no value; up to two files per station, also of closed ones: `…_d_recent.csv` (this year) and `…_d_historical.csv` (up to the end of last year, partly since 1901, so only the end of the file is asked for with `Range`), about 120 MB in all. The 16 stations of observers owned by the SLF are left out, `slf` has them | CC BY ([smn](https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-smn), [nime](https://data.geo.admin.ch/api/stac/v1/collections/ch.meteoschweiz.ogd-nime), read 2026-12-28) |
| `ehyd` | Observers of the Austrian hydrographic service, checked values up to the last yearbook (summer 2023), not in `SNOW_DEPTH_SOURCES` as there are no current ones. `https://ehyd.gv.at/services`: stations and their files from `Messstellen?filter=nlv` (places in EPSG:3857), then for each `MessstellenExtraData/nlv?id=<station>&file=1` (name, heights) and the file with `ftyp` `nlv_schneehoehe` (cm at 7:00 CET, `Lücke` = no value, `0,001` = less than 0.5 cm; from 1970, only the end is asked for with `Range`) | CC BY 4.0, also for commercial use, to be named as “Datenquelle: ehyd.gv.at” with a link ([metadata](https://geoportal.inspire.gv.at/metadatensuche/inspire/api/records/55e494dd-e0af-4806-95d6-86e30dde0504), read 2026-12-28) |
| `meteotrentino` | Observers in the morning, not validated: stations from `https://dati.meteotrentino.it/service.asmx/listaCampiNeve`, then an answer for each station and season `rilieviNeveStagionaliUnaStazioneJson?stagione=<year>&camponeve=<code>` (the year in which it began, September to August); `HS` in cm (`HSnum` has 0 where nothing was measured), `///` or `null` = no value, `Ora` = local time. The service fails (HTTP 500) for the season 2025/26 of 16 stations and the current one of five because of values in its own database that are no numbers (2026-12-28); these seasons are left out | CC BY 4.0, also for the past winters ([Campi neve](https://www.meteotrentino.it/dati/neve/campi-neve/), read 2026-12-28) |
| `avalanche-report` | Files in the format SMET, unchecked raw data, one or two requests for each station of the operators below: the addresses are in `properties.dataURLs` of the file of the current values, those that reach back the farthest are read. LWD Tirol `https://wiski.tirol.gv.at/lawine/grafiken/smet/all/` and LWD Südtirol `https://geoservices.buergernetz.bz.it/services/meteo/v1/station/data/smetwinterstats/`: the mean of every day, for all winters. The hydrographic service of Tyrol `…/smet/winter/` (every 15 minutes; its files in `all/` are listed, but answer 404) and Carinthia `https://smet.hydrographie.info/<id>_12m.smet` (every 10 minutes): the last twelve months. Salzburg and Styria `https://lawinen.at/smet/{sbg,stm}/jahr/` (every 10 minutes): since 2025-12-11. `HS` in metres; down to -0.1 = no snow, lower values (`-777`, `-999`, `-7.77`) = no value; times without `Z` are in CET. Stored is the median of each complete day in CET (2026-12-28) | as for the current values, see below |
| `snotel` | The interface of the current values, also for closed stations (`activeOnly=false`): `data?elements=SNWD&duration=DAILY&periodRef=START`, ten stations and all winters a request, about 1.2 MB each, up to 80 km around the ski areas (ADR-0055); inches at midnight in the local standard time, values marked as suspect are left out by the interface | US public domain ([catalog of the US government](https://catalog.data.gov/dataset/snowpack-telemetry-network-snotel)) |
| `ghcn-daily` | Global Historical Climatology Network daily of NOAA, only its stations in the USA (`US…`): weather stations and observers, among them the volunteers of CoCoRaHS. SNOTEL (`USS…`) is left out, `snotel` has it. Not in `SNOW_DEPTH_SOURCES`, as the values come a few days late. The copy that NOAA publishes for downloads, `https://noaa-ghcn-pds.s3.amazonaws.com`: stations from `ghcnd-stations.txt` (11 MB, fixed columns, elevation `-999.9` = unknown), values from `parquet/by_year/YEAR=<year>/ELEMENT=SNWD/`, about seven files a year, 10 MB together, in mm, renamed every day and so listed first; values with a `Q_FLAG` (failed a check) are left out. Up to 80 km around the ski areas (ADR-0055), read twice to leave out stations with too few winters, about 200 MB in all | CC0 1.0 ([NOAA Open Data Dissemination](https://registry.opendata.aws/noaa-ghcn/), read 2026-12-29): no restrictions on the use; NOAA asks to be named, changed values may not be called original (they are rounded to centimetres here), no endorsement may be implied. The [page of the dataset](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily) and its [readme](https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt) name no terms, only how to cite it |
| `smhi` | The interface of the current values, also for closed stations, up to two files for each: `period/corrected-archive` (checked, all years, without about the last three months, up to 0.2 MB, 20 KB compressed) and for open ones `period/latest-months` (the last four) for the days after it. Quality `G` (checked and approved) and `Y` (roughly checked) are both used, bad values are left out by the interface. Up to 80 km around the ski areas (ADR-0055) | CC BY 4.0 as above |
| `chmi` | Checked values up to the end of a year, also of stations closed since the first of the ten winters: `historical_csv/data/daily/snow/dly-<id>-SCE.csv`, about 1.3 MB from the first day of the station on, of which only the end with the last ten winters is loaded (about 0.25 MB). Flag `A` (influenced by artificial snow) is left out; an empty value is a missing one. The months since the last edition are not read, as they would be a file with all elements for each station and month | CC BY 4.0 as above |
| `arpa-lombardia` | Automatic stations of ARPA Lombardia with snow depths (57, some closed), not in `SNOW_DEPTH_SOURCES` as the current values come about a day late. Open data of the region, `https://www.dati.lombardia.it/resource/<dataset>.json` with SoQL: stations `nf78-nj6b` (`tipologia='Altezza Neve'`), values every 10 to 30 minutes from 2011 to 2020 `id9e-7wf3` and since 2021 `uqbu-tt6m` (up to 2026-02-28). Only the value at 7:00 CET (`ora solare`) that is marked as valid (`stato='VA'`) is asked for, cm, one request for each dataset (about 5 s) | [CC0](https://www.dati.lombardia.it/d/uqbu-tt6m) (read 2026-12-29) |
| `met-norway` | The interface of the current values, also for closed stations: ten stations and all winters a request (75 requests for about 600 stations), up to 80 km around the ski areas (ADR-0055). Most values are from automatic stations, many along roads, and have quality code 2 (not controlled): in winter about 0.03 % of the days are a false zero and single peaks occur, too few to change a rating | NLOD and CC BY 4.0 as above |

GHCN-Daily also has stations of other countries. They are not used: NOAA gets them from the weather services there, whose own
terms may be stricter (Sweden and Norway partly through ECA&D, for non-commercial use only).

The older yearly files of the current values of Météo-France (`nivo_<year>.csv.gz`) are not used: the observers of the ski areas
report during the season only, so that a single station has six complete winters. With the climatological stations 231 have.

The file of avalanche.report holds stations of many operators; only those with an open licence are used:

| Operator in the file | Licence (each CC BY 4.0) |
|---|---|
| `LWD Tirol`, `LWD Bozen`, `LWD Kärnten` | [terms of avalanche.report](https://avalanche.report/more/open-data) (read in the source of the website); they exclude other operators |
| `LWD Salzburg` | [imprint](https://lawine.salzburg.at/impressum): “Land Salzburg, Lawinenwarndienst Salzburg, CC BY 4.0” |
| `Land Steiermark LWD` | [terms](https://lawine-steiermark.at/kontakt/nutzungsbedingungen): “Lawinenwarndienst Steiermark, Amt der Steiermärkischen Landesregierung” |
| `HD Tirol` | open data of the hydrographic service (data.gv.at, “Schneehöhendaten Stationen Hydrographischer Dienst Tirol”) |

Not used: Bavaria (needs [consent](https://lawinenwarndienst.bayern.de/impressum/)), Vorarlberg and cable car companies (no terms found, to be asked), Upper and Lower
Austria, Slovenia, Friuli (not checked), Arpa Piemonte directly (past values on request and against payment).

## Default Region

Derived from OSM aerialway extents (Damüls, Mellau, Faschina; lifts span
lat 47.268–47.347, lon 9.855–9.908, verified with OpenSkiData lifts) plus ≥ 1.4 km margin.
The OSM `site=piste` relation 6940815 extends further east (to lon 9.956) through members
without lifts; these are intentionally not covered. From M3 on, this region is the ski area
`osm-relation-6940815` and its bbox comes from `deriveRegionBox`. It is no longer shown at start (FR-SEARCH-012:
redirect instead) but stays the reference region for measurements (NFR-PERF-*).

```ts
export const DAMUELS_MELLAU = {
  id: 'damuels-mellau',
  name: 'Damüls-Mellau',
  bbox: { minLon: 9.835, minLat: 47.255, maxLon: 9.935, maxLat: 47.360 },
};
```

- Approx. 7.5 km × 11.7 km ≈ 88 km², elevation ~690 m (Mellau) to ~2,090 m (Damülser Mittagsspitze).
- GLO-30: single tile `N47_00_E009_00`, native grid ≈ 360 × 378 samples (1″ spacing).
