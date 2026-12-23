# @slopescape/backend

Fastify API that serves terrain (BEV ALS-DTM in Austria, else Copernicus
GLO-30), map textures and OSM map layers for a bounding box, plus the ski-area
catalog with lifts and runs from OpenSkiData. Architecture and API contracts:
[`specs/02-architecture.md`](../../specs/02-architecture.md),
[`specs/04-api.md`](../../specs/04-api.md).

## Scripts

Run from the repository root:

| Command                                                | Purpose                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `npm run dev`                                          | Backend (`tsx watch`, port 3000) + frontend with `/api` proxy                   |
| `npm run dev -w apps/backend`                          | Backend only                                                                    |
| `npm run build -w apps/backend`                        | Bundle to `dist/` (tsdown)                                                      |
| `npm run start -w apps/backend`                        | Run the built bundle                                                            |
| `docker build -t slopescape .`                         | Single image with API + frontend, see `specs/09-deployment.md`                  |
| `npm run import:osm -w apps/backend -- europe/austria` | Fill the OSM tile cache from a Geofabrik extract (needs osmium-tool), see below |
| `npm run import:skidata -w apps/backend`               | Run the OpenSkiData catalog import once (also runs on start and periodically)   |

## Configuration

All settings are environment variables, parsed and validated in `src/config/`
(zod).

For local overrides and secrets (e.g. Overpass URLs containing an API key), copy
`.env.example` to `apps/backend/.env`. The file is gitignored and loaded on
start if present; variables set in the real environment take precedence.

| Variable                    | Default                                                     | Description                                                                                                                                                                                        |
| --------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                      | `3000`                                                      | HTTP port                                                                                                                                                                                          |
| `HOST`                      | `127.0.0.1`                                                 | Bind address (`0.0.0.0` in containers)                                                                                                                                                             |
| `COPERNICUS_BASE_URL`       | `https://copernicus-dem-30m.s3.amazonaws.com`               | Base URL of the Copernicus GLO-30 COG bucket                                                                                                                                                       |
| `ELEVATION_SOURCES`         | `bev-als-dtm,copernicus-glo30`                              | Elevation sources in priority order (finest first); the first one covering the whole region is used, `copernicus-glo30` must be last (ADR-0022)                                                    |
| `BEV_ALS_DTM_URL`           | `https://data.bev.gv.at/download/ALS/DTM/20250915/`         | Folder of the BEV ALS-DTM mosaic (Austria, 1 m); the path names the yearly reference date, update it for a new mosaic                                                                              |
| `CACHE_DIR`                 | `.cache`                                                    | Directory for cached DEM tiles, map tiles and textures (relative to the working directory)                                                                                                         |
| `LEGAL_DIR`                 | `.legal`                                                    | Directory of the operator's `legal-notice.md` and `privacy.md`, served at `/legal/<id>` and linked in the menu only if present (ADR-0034; `/data/legal` in the Docker image)                       |
| `LEGAL_NOTICE_URL`          | –                                                           | URL of a legal notice hosted elsewhere; linked in the menu instead of `LEGAL_DIR/legal-notice.md`, `/legal/legal-notice` redirects there (ADR-0034)                                                |
| `PRIVACY_URL`               | –                                                           | URL of a privacy policy hosted elsewhere; linked instead of `LEGAL_DIR/privacy.md` (ADR-0034)                                                                                                      |
| `STATIC_DIR`                | –                                                           | Directory of the built frontend; if set, it is served under `/` (set to `/app/public` in the Docker image)                                                                                         |
| `MAX_REGION_AREA_KM2`       | `400`                                                       | Largest accepted bbox; larger requests return 422                                                                                                                                                  |
| `MAX_GRID_SIZE`             | `1024`                                                      | Upper limit for the terrain grid per axis (16–4096)                                                                                                                                                |
| `MAX_TEXTURE_SIZE`          | `8192`                                                      | Upper limit for the longer texture side in px (256–8192)                                                                                                                                           |
| `TILE_USER_AGENT`           | `SlopeScape/0.1 (+https://github.com/malteroba/slopescape)` | User-Agent for map tile requests (required by tile usage policies)                                                                                                                                 |
| `OPENSKIDATA_BASE_URL`      | `https://tiles.openskimap.org`                              | Source of the OpenSkiData GeoJSON exports                                                                                                                                                          |
| `OVERPASS_URLS`             | `overpass-api.de`, then `overpass.private.coffee`           | Overpass endpoints (comma list, tried in order) for the map layers (`/api/v1/layers/*`); one request at a time, waits for a free slot (`/api/status`), 429 pauses an endpoint ≥ 30 s               |
| `SKI_CATALOG_COUNTRIES`     | – (all countries)                                           | Limits the ski-area catalog to these ISO country codes (comma/space separated); applies from the next imported build                                                                               |
| `SKI_HIDE_CUT_NEIGHBOURS`   | `true`                                                      | Hides neighbouring ski areas that are not connected on skis and would be cut at the edge of the model; a restart applies it                                                                        |
| `SKI_IMPORT_ENABLED`        | `true`                                                      | Run the catalog import on start and periodically                                                                                                                                                   |
| `SKI_IMPORT_INTERVAL_HOURS` | `6`                                                         | Interval of the periodic catalog import                                                                                                                                                            |
| `OSM_ELEMENTS_CACHE_DAYS`   | `365`                                                       | Lifetime of cached raw Overpass responses (`osm/`)                                                                                                                                                 |
| `MAP_LAYER_CACHE_DAYS`      | `14`                                                        | Lifetime of cached map-layer features (`layers/`); expired ones are rebuilt from the cached Overpass responses                                                                                     |
| `OSM_EXTRACT_DIR`           | `.osm-extracts`                                             | Downloads and intermediate files of `npm run import:osm`                                                                                                                                           |
| `TERRAIN_CACHE_DAYS`        | `30`                                                        | Lifetime of finished terrain grids (`terrain/`)                                                                                                                                                    |
| `TEXTURE_CACHE_DAYS`        | `30`                                                        | Lifetime of rendered textures (`textures/`)                                                                                                                                                        |
| `MAP_TILE_CACHE_DAYS`       | `30`                                                        | Lifetime of OSM and OpenTopoMap tiles (`map-tiles/`); imagery tiles never expire                                                                                                                   |
| `BASE_MAP_DELIVERY`         | `backend`                                                   | Images of the map of ski areas: `backend` loads and caches them here, `direct` lets the browsers load them from EOX, which then sees the visitors' IP addresses (mention it in the privacy policy) |

## Cache

DEM tiles are downloaded once (~20–50 MB each) and stored under
`$CACHE_DIR/copernicus-glo30/`. Missing tiles (sea, 404/403) are stored as empty
markers. Cached regions work offline; delete the directory to force a cold
start.

Map tiles are cached under `$CACHE_DIR/map-tiles/{sourceId}/` (OSM and
OpenTopoMap for `MAP_TILE_CACHE_DAYS`, imagery forever), rendered textures under
`$CACHE_DIR/textures/` (`TEXTURE_CACHE_DAYS`), finished terrain grids (per
source, box and grid size) under `$CACHE_DIR/terrain/` (`TERRAIN_CACHE_DAYS`).
Overpass responses are cached under `$CACHE_DIR/osm/`
(`OSM_ELEMENTS_CACHE_DAYS`), map-layer features under
`$CACHE_DIR/layers/<layer>-v<version>/` (`MAP_LAYER_CACHE_DAYS`); raising a
layer's `version` in the code builds them again, folders of older versions can
be deleted. Every entry has a `.meta.json` with its creation time; lifetimes are
checked on read, so changing a variable also applies to entries already cached
(ADR-0018).

JSON entries and terrain grids are stored compressed as `<key>.zst` (read them
with `zstdcat`); all other formats are compressed already (ADR-0036).

## OSM extract import

Map layers query Overpass per z12 tile and cache the answers under
`$CACHE_DIR/osm/`. To query Overpass as little as possible, the same entries can
be built offline from an OSM extract (ADR-0020):

```sh
npm run import:osm -w apps/backend -- europe/austria          # Geofabrik region name
npm run import:osm -w apps/backend -- https://download.geofabrik.de/europe/austria-latest.osm.pbf
npm run import:osm -w apps/backend -- path/to/region.osm.pbf  # needs path/to/region.poly next to it
```

- Needs [osmium-tool](https://osmcode.org/osmium-tool/)
  (`apt install osmium-tool`); the server and the Docker image do not.
- Downloads go to `OSM_EXTRACT_DIR` (default `apps/backend/.osm-extracts/`,
  gitignored) and are reused; delete a file there to download it again
  (Geofabrik updates daily, monthly is plenty for us).
- Needs the ski-area catalog in the cache
  (`npm run import:skidata -w apps/backend`, or start the server once): only
  tiles that a ski area needs are written. Run the import again when ski areas
  were added.
- Only z12 tiles completely inside the extract boundary (`.poly`) are written,
  for every map layer and also when empty; tiles on the boundary stay with
  Overpass.
- Run it with the code version that is deployed: the cache folders are named
  `<layer id>-<selectors hash>` (e.g. `osm/landcover-cf179235/`), and the hash
  changes with the layer selectors (ADR-0027).
- To use the result on the server, copy only `osm/` into the server's cache
  volume, e.g.
  `rsync -a apps/backend/.cache/osm/ user@server:/srv/slopescape/data/osm/` (see
  the root README). Ages are kept in the `.meta.json` files, so a copy without
  timestamps is fine. Cached layer features (`layers/`) still expire after
  `MAP_LAYER_CACHE_DAYS` and are then rebuilt from the imported tiles.
