# @slopescape/backend

Fastify API that serves terrain (Mapterhorn, else Copernicus GLO-30), map
textures and OSM map layers for a bounding box, plus the ski-area catalog with
lifts and runs from OpenSkiData, and the weather of a ski area (forecast from
Open-Meteo, snow depths from measuring networks). Architecture and API
contracts: [`specs/02-architecture.md`](../../specs/02-architecture.md),
[`specs/04-api.md`](../../specs/04-api.md).

## Scripts

Run from the repository root:

| Command                                                  | Purpose                                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `npm run dev`                                            | Backend (`tsx watch`, port 3000) + frontend with `/api` proxy                   |
| `npm run dev -w apps/backend`                            | Backend only                                                                    |
| `npm run build -w apps/backend`                          | Bundle to `dist/` (tsdown)                                                      |
| `npm run start -w apps/backend`                          | Run the built bundle                                                            |
| `docker build -t slopescape .`                           | Single image with API + frontend, see `specs/09-deployment.md`                  |
| `npm run import:osm -w apps/backend -- europe/austria`   | Fill the OSM tile cache from a Geofabrik extract (needs osmium-tool), see below |
| `npm run import:skidata -w apps/backend`                 | Run the OpenSkiData catalog import once (also runs on start and periodically)   |
| `npm run import:snowdepths -w apps/backend -- geosphere` | Add the past winters of a measuring network to the database, see below          |

## Configuration

All settings are environment variables, parsed and validated in `src/config/`
(zod).

For local overrides and secrets (e.g. Overpass URLs containing an API key), copy
`.env.example` to `apps/backend/.env`. The file is gitignored and loaded on
start if present; variables set in the real environment take precedence.

All variables with their defaults:
[`specs/10-configuration.md`](../../specs/10-configuration.md).

## Cache

Copernicus tiles are downloaded once (~20–50 MB each) and stored under
`$CACHE_DIR/copernicus-glo30/`. Missing tiles (sea, 404/403) are stored as empty
markers. Cached regions work offline; delete the directory to force a cold
start.

Mapterhorn tiles are kept under `$CACHE_DIR/mapterhorn/` (`TERRAIN_CACHE_DAYS`),
the OpenSkiData files of the last imported build under `$CACHE_DIR/openskidata/`
and the ski-area catalog with lifts and runs under `$CACHE_DIR/skidata/`.

Map tiles are cached under `$CACHE_DIR/map-tiles/{sourceId}/` (OpenTopoMap and
the map of ski areas for `MAP_TILE_CACHE_DAYS`, imagery forever), rendered
textures under `$CACHE_DIR/textures/` (`TEXTURE_CACHE_DAYS`), finished terrain
grids (per source, box and grid size) under `$CACHE_DIR/terrain/`
(`TERRAIN_CACHE_DAYS`; under `provisional/` for 10 minutes while Mapterhorn
cannot be read). Overpass responses are cached under `$CACHE_DIR/osm/`
(`OSM_ELEMENTS_CACHE_DAYS`), map-layer features under
`$CACHE_DIR/layers/<layer>-v<version>/` (`MAP_LAYER_CACHE_DAYS`); raising a
layer's `version` in the code builds them again, folders of older versions can
be deleted. Every entry has a `.meta.json` with its creation time; lifetimes are
checked on read, so changing a variable also applies to entries already cached
(ADR-0018). The weather is kept in memory (ADR-0043).

JSON entries and terrain grids are stored compressed as `<key>.zst` (read them
with `zstdcat`); all other formats are compressed already (ADR-0036).

## Database

Measured snow depths are stored in a SQLite file, `DATABASE_FILE` (default
`apps/backend/.data/slopescape.db`, gitignored; ADR-0055). It is created on the
first start. Unlike the cache it cannot be loaded again. To look into it:

```sh
sqlite3 apps/backend/.data/slopescape.db \
  "SELECT network, name, day, depth_cm FROM snow_depth JOIN station ON station.id = station_id ORDER BY day DESC LIMIT 20"
```

The schema is built by the SQL files in `migrations/`, which run at the start as
needed. To change it, add the next file (`V002__name.sql`, …); never change one
that was released.

## Snow depth archive import

The server collects snow depths only from its first start on. The winters before
come from the archives of the networks (ADR-0055), so far `geosphere`:

```sh
npm run import:snowdepths -w apps/backend -- geosphere        # the last ten winters and the current one
npm run import:snowdepths -w apps/backend -- geosphere 2010   # from the winter 2010/11 on
```

- Writes to `DATABASE_FILE`. Values of the server from later the same day stay,
  and the import can be run again at any time, e.g. after a failure.
- Needs the ski-area catalog in the cache
  (`npm run import:skidata -w apps/backend`): only stations around ski areas are
  imported.
- For the database of a server see
  [`specs/09-deployment.md`](../../specs/09-deployment.md#importing-snow-depth-archives).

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
