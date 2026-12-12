# @slopescape/backend

Fastify API that serves Copernicus DEM terrain and map textures for a bounding
box. Architecture and API contracts:
[`specs/02-architecture.md`](../../specs/02-architecture.md),
[`specs/04-api.md`](../../specs/04-api.md).

## Scripts

Run from the repository root:

| Command                         | Purpose                                                        |
| ------------------------------- | -------------------------------------------------------------- |
| `npm run dev`                   | Backend (`tsx watch`, port 3000) + frontend with `/api` proxy  |
| `npm run dev -w apps/backend`   | Backend only                                                   |
| `npm run build -w apps/backend` | Bundle to `dist/` (tsdown)                                     |
| `npm run start -w apps/backend` | Run the built bundle                                           |
| `docker build -t slopescape .`  | Single image with API + frontend, see `specs/09-deployment.md` |

## Configuration

All settings are environment variables, parsed and validated in `src/config/`
(zod).

For local overrides and secrets (e.g. Overpass URLs containing an API key), copy
`.env.example` to `apps/backend/.env`. The file is gitignored and loaded on
start if present; variables set in the real environment take precedence.

| Variable                    | Default                                           | Description                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PORT`                      | `3000`                                            | HTTP port                                                                                                                                                                            |
| `HOST`                      | `127.0.0.1`                                       | Bind address (`0.0.0.0` in containers)                                                                                                                                               |
| `COPERNICUS_BASE_URL`       | `https://copernicus-dem-30m.s3.amazonaws.com`     | Base URL of the Copernicus GLO-30 COG bucket                                                                                                                                         |
| `CACHE_DIR`                 | `.cache`                                          | Directory for cached DEM tiles, map tiles and textures (relative to the working directory)                                                                                           |
| `STATIC_DIR`                | –                                                 | Directory of the built frontend; if set, it is served under `/` (set to `/app/public` in the Docker image)                                                                           |
| `MAX_REGION_AREA_KM2`       | `400`                                             | Largest accepted bbox; larger requests return 422                                                                                                                                    |
| `MAX_GRID_SIZE`             | `1024`                                            | Upper limit for the terrain grid per axis (16–4096)                                                                                                                                  |
| `MAX_TEXTURE_SIZE`          | `4096`                                            | Upper limit for the longer texture side in px (256–8192)                                                                                                                             |
| `TILE_USER_AGENT`           | `SlopeScape/0.1 (self-hosted 3D ski area viewer)` | User-Agent for map tile requests (required by tile usage policies)                                                                                                                   |
| `OPENSKIDATA_BASE_URL`      | `https://tiles.openskimap.org`                    | Source of the OpenSkiData GeoJSON exports                                                                                                                                            |
| `OVERPASS_URLS`             | `overpass-api.de`, then `overpass.private.coffee` | Overpass endpoints (comma list, tried in order) for the map layers (`/api/v1/layers/*`); one request at a time, waits for a free slot (`/api/status`), 429 pauses an endpoint ≥ 30 s |
| `SKI_CATALOG_COUNTRIES`     | Alpine countries (see `config.ts`)                | ISO country codes (comma/space separated) included in the ski-area catalog                                                                                                           |
| `SKI_IMPORT_ENABLED`        | `true`                                            | Run the catalog import on start and periodically                                                                                                                                     |
| `SKI_IMPORT_INTERVAL_HOURS` | `6`                                               | Interval of the periodic catalog import                                                                                                                                              |
| `OSM_ELEMENTS_CACHE_DAYS`   | `365`                                             | Lifetime of cached raw Overpass responses (`osm/`)                                                                                                                                   |
| `MAP_LAYER_CACHE_DAYS`      | `14`                                              | Lifetime of cached map-layer features (`layers/`); expired ones are rebuilt from the cached Overpass responses                                                                       |
| `TEXTURE_CACHE_DAYS`        | `30`                                              | Lifetime of rendered textures (`textures/`)                                                                                                                                          |
| `MAP_TILE_CACHE_DAYS`       | `30`                                              | Lifetime of OSM and OpenTopoMap tiles (`map-tiles/`); imagery tiles never expire                                                                                                     |

## Cache

DEM tiles are downloaded once (~20–50 MB each) and stored under
`$CACHE_DIR/copernicus-glo30/`. Missing tiles (sea, 404/403) are stored as empty
markers. Cached regions work offline; delete the directory to force a cold
start.

Map tiles are cached under `$CACHE_DIR/map-tiles/{sourceId}/` (OSM and
OpenTopoMap for `MAP_TILE_CACHE_DAYS`, imagery forever), rendered textures under
`$CACHE_DIR/textures/` (`TEXTURE_CACHE_DAYS`). Overpass responses are cached
under `$CACHE_DIR/osm/` (`OSM_ELEMENTS_CACHE_DAYS`), map-layer features under
`$CACHE_DIR/layers/` (`MAP_LAYER_CACHE_DAYS`). Every entry has a `.meta.json`
with its creation time; lifetimes are checked on read, so changing a variable
also applies to entries already cached (ADR-0018).
