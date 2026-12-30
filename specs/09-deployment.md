# 09 – Deployment

SlopeScape ships as **one Docker image** ([ADR-0009](adr/0009-single-docker-image.md)): the Fastify
backend serves the API under `/api/v1` and the built frontend under `/`.

## Build and Run

```sh
docker build -t slopescape .
docker run -d --name slopescape -p 3000:3000 -v slopescape-data:/data slopescape
```

Open `http://localhost:3000`. The ski-area search answers `503` until the first catalog import has
finished (about a minute, downloads ≈ 300 MB from OpenSkiData); later starts load the catalog from `/data`.

## CI and Registry

| Workflow | Trigger | Does |
|----------|---------|------|
| `.github/workflows/ci.yml` | push to `main`, pull requests, manual | `npm ci`, format check, lint, Knip, typecheck, tests, build |
| `.github/workflows/docker.yml` | manual (`workflow_dispatch`) | builds the image (`linux/amd64`) and pushes it to `ghcr.io/malteroba/slopescape` |

Image tags come from `version` in the root `package.json`: e.g. `1.3.0`, `1.3` and `latest` (only when
run on `main`), plus `sha-<short>` on every run. The menu of the app shows the same version (FR-MENU-005). Release: bump the version (`npm version minor
--no-git-tag-version` or by hand), commit, push, tag the commit `v<version>`, publish a GitHub release with the changes
and the notes for operators, then run the workflow (Actions → Docker → Run workflow). Update on the server: `docker compose pull && docker compose up -d`.

Dependency updates: Dependabot (`.github/dependabot.yml`) opens weekly pull requests for npm (all workspaces via the
root lockfile; minor and patch grouped, majors one by one), GitHub Actions (grouped) and the Dockerfile base images.
CI checks them like any pull request; the maintainer reviews and merges.

## Own Server

Target: own server, run with Docker Compose (example:
[examples/compose.yaml](../examples/compose.yaml)), TLS via an **existing reverse proxy** (Q3 / R16).

- Bind the port to `127.0.0.1` so only the proxy reaches the app.
- Mount `./data` next to the `compose.yaml` as `/data` (bind mount, owned by uid 1000, the image's
  `node` user): it survives updates and can be filled from outside, e.g. with the OSM tile cache built
  offline ([ADR-0020](adr/0020-osm-tile-cache-from-extracts.md), README “Pre-caching OSM data”).
- Proxy read timeout ≥ 120 s: cold terrain/texture requests can take a while.
- Set `TILE_USER_AGENT` to something identifying your instance (URL or contact), as the tile
  usage policies ask for it. The default names the project repository
  (`SlopeScape/0.1 (+https://github.com/malteroba/slopescape)`).
- Rendering style (piste colours, opacities, widths, see [06 – Rendering](06-rendering.md#rendering-style)):
  mount an own JSON over `/app/public/rendering-style.json`, e.g.
  `volumes: ['./rendering-style.json:/app/public/rendering-style.json:ro']`; a browser reload applies changes.
  Files from 1.1.0 or older: `runs.colors.difficulty` now has the keys `green`, `blue`, `red`, `black`, `orange`
  instead of the difficulties, and `labels.pinMaxDistance` is replaced by `labels.categoryMaxDistances.<category>`; with
  an old key the whole file is invalid and the defaults apply.
  Files from 1.2.0 or older: `landCover.rockThresholds[].ridgeRockDegrees` and `landCover.colors.rock` are gone
  ([ADR-0042](adr/0042-ground-from-relief.md)); with one of them the whole file is invalid too. Take over the new
  `rockThresholds` as well: the old angles were made for another calculation and show far too much rock.
  Files from 1.3.0 or older: `cliffs.width`, `height`, `heightVariation`, `shadeVariation` and `color` are gone, replaced by `ribWidth`,
  `maxReach`, `maxDepth`, `groundErrorM`, `snowCover` and `brightness` ([ADR-0051](adr/0051-sculpted-cliff-faces.md)); with one of them the whole file is invalid too.
  A copied `terrain.maxErrorM` of 4 stays valid, but keeps the smaller facets in the snow; the default is 8 now, with the new
  `terrain.steepErrorM` and `terrain.calmShare` ([ADR-0052](adr/0052-calm-gentle-ground.md)).
- Map-layer features are cached per layer version (`layers/<id>-v<version>/`). Folders of older versions, and those
  without a version from 1.1.0 or older, are no longer read; the daily cleanup deletes their files.
- Dams ([ADR-0053](adr/0053-dam-walls-as-bodies.md)), when updating from 1.3.0 or older: the new OSM query `dams` is not in existing
  caches. The server asks Overpass for it on first use; where the cache was filled from an extract, run `npm run import:osm` again.
- Terrain from Mapterhorn ([ADR-0046](adr/0046-mapterhorn-elevation.md)), when updating from 1.2.0 or older: the server needs
  access to `tiles.mapterhorn.com`. `BEV_ALS_DTM_URL` is gone, and an `ELEVATION_SOURCES` that still names `bev-als-dtm`
  keeps the backend from starting: remove it. The cache folder `bev-als-dtm/` is no longer read and can be deleted.
- Outdated OSM objects, e.g. a station in its old place after a lift was rebuilt: set `ADMIN_API_KEY` (optional) and load the layer of
  that ski area again ([04 – API](04-api.md#post-apiv1ski-areasidlayerslayerrefresh), [ADR-0058](adr/0058-api-key-for-operator-endpoints.md)).
- Cache cleanup ([ADR-0057](adr/0057-delete-old-cache-files.md)), when updating from 1.4.0 or older: the first start deletes files older
  than 90 days from `textures/`, `terrain/`, `mapterhorn/`, `layers/` and `map-tiles/`. To keep them longer, set `CACHE_CLEANUP_DAYS` before.
- Snow depths ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)), when updating from 1.4.0 or older: the server creates
  `/data/slopescape.db`. It does not start if it cannot write there. Stop the server before replacing the file.
  After the first start it also imports the past ten winters in the background, of GeoSphere Austria and the SLF (about a minute
  each, the SLF needs access to `measurement-data.slf.ch`), of the DWD (about eight minutes, a file or two for each station), of Météo-France (a few minutes, about 160 MB to download),
  of MeteoSwiss (about three minutes), of eHYD (about five minutes, needs access to `ehyd.gv.at`), of Meteotrentino (about two
  minutes), of the avalanche warning services (about two minutes, needs access to `wiski.tirol.gv.at`,
  `geoservices.buergernetz.bz.it`, `smet.hydrographie.info` and `lawinen.at`), of SNOTEL (about five minutes, about 100 MB to
  download), of GHCN-Daily (about eight minutes, about 200 MB to download, needs access to `noaa-ghcn-pds.s3.amazonaws.com`),
  of SMHI (about three minutes, needs access to `opendata-download-metobs.smhi.se`) and of ČHMÚ (about 12 minutes, about 190 MB to
  download, needs access to `opendata.chmi.cz`). That of ARPA Lombardia (a few seconds)
  needs access to `www.dati.lombardia.it`. The database then has roughly 660 MB.
  For the snow depths of Norway set `MET_NORWAY_CLIENT_ID`, free of charge
  ([instructions](10-configuration.md#client-id-of-met-norway), needs access to `frost.met.no`); without it the rest works as before.
  Its past winters take about six minutes and 40 MB in the database.
  The server reads the archives again every August and when one has a new edition.
  The current values of Italy need access to `meteohub.agenziaitaliameteo.it`.
  It reads the stations around the ski areas at the start and then every three hours, and shows snow depths only from this file.
  With `SNOW_DEPTH_COLLECTION_ENABLED=false` it does not read any, so none are shown unless another instance fills the file.
  `SNOW_DEPTH_ARCHIVE_ENABLED=false` switches off the import of past winters on its own,
  `SNOW_DEPTH_ARCHIVES` selects the archives one by one, e.g. `geosphere,slf` (default: `all`). Without past winters in the file no
  ski area has a snow reliability ([ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md)). After the update it appears
  once the ski areas have been imported again, which happens by itself, at the next full hour at the latest.
- Privacy policy, when updating from 1.3.0 or older: opened without a selection, the app now shows the ski area viewed last
  (FR-SEARCH-012). Check whether your own `privacy.md` names this use of `slopescape.recentSkiAreas`; the template
  `examples/legal/privacy.md` does.
- Weather ([ADR-0043](adr/0043-weather-from-several-sources.md)), when updating from 1.2.0 or older: a server with restricted
  outgoing access also needs `api.open-meteo.com` and the hosts of the measuring networks
  ([05 – Data Sources](05-data-sources.md#5-weather--m11)). See also [Before Going Public](#before-going-public).

## Image

| Stage | Content |
|-------|---------|
| `build` | `npm ci` + `npm run build` of backend (tsdown) and frontend (Vite) |
| `runtime-deps` | `npm ci --omit=dev --workspace apps/backend` – backend runtime dependencies only (`@slopescape/contracts` is bundled) |
| final (`node:26-slim`) | `dist/main.mjs`, `migrations/`, `node_modules/`, frontend in `public/`; runs as user `node`; ≈ 300 MB |

- `VOLUME /data` holds the cache (`CACHE_DIR`): DEM tiles, map tiles, textures, ski-area catalog, OSM tiles.
  Keep it across deployments, otherwise every region is a cold start again. Old files are deleted once a day
  (`CACHE_CLEANUP_DAYS`, [ADR-0057](adr/0057-delete-old-cache-files.md)); there is no fixed limit, so watch the free space.
- `/data/slopescape.db` (`DATABASE_FILE`) is the database of measured snow depths ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)).
  It is no cache: do not delete it with the rest, and include it in your backups.
- `HEALTHCHECK` calls `GET /api/v1/health`.
- `SIGTERM` closes the server gracefully (open requests finish, schedulers stop, database is closed).
- Logs are plain-text lines on stdout/stderr via `ConsoleLogger` ([ADR-0017](adr/0017-console-logging.md)).

## Configuration

All environment variables, and the values the image sets: [10 – Configuration](10-configuration.md).

## HTTP Caching

| Path | `Cache-Control` |
|------|-----------------|
| `/assets/*` (content-hashed by Vite) | `public, max-age=31536000, immutable` |
| `/`, `index.html`, other static files | `no-cache` (revalidated with ETag) |
| API | per endpoint, see [04-api.md](04-api.md) |

## Before Going Public

- **Legal notice and privacy policy:** copy the templates from [examples/legal/](../examples/legal/) to
  `./legal/` next to the `compose.yaml` (`legal-notice.md`, `privacy.md`), which the example mounts read-only as `/data/legal`
  (without that mount: `./data/legal/`; with it, files there are hidden), fill in the placeholders and adapt them; the menu links a page
  only while its file exists ([ADR-0034](adr/0034-operator-legal-pages.md)). Pages already hosted elsewhere: set
  `LEGAL_NOTICE_URL` / `PRIVACY_URL` instead.
  Privacy policies copied from the template of 1.2.0 or older lack the weather among the data loaded through the server
  (section 2) and, in the browser's `localStorage` (section 4), the performance stats setting (`slopescape.settings`) and the
  remembered filters of the list of ski areas (`slopescape.skiAreaList`): add them from the template. Those of 1.3.0 or older lack the
  favourite ski areas (`slopescape.favouriteSkiAreas`, section 4).

- **Licences:** serving the derived OpenSkiData catalog publicly (search API) is a distribution of
  a derived database under ODbL 1.0 → share-alike obligations (see [open-questions.md](open-questions.md) Q3).
  Attributions are shown in the UI.
- **Usage policies:** tile providers, Mapterhorn and the Copernicus bucket are requested on cache misses only;
  a public instance should add rate limiting (not implemented yet).
- **Weather:** Open-Meteo is free for non-commercial instances only (no advertising, no subscriptions), and its limit counts per
  IP address: lower `OPEN_METEO_MAX_CALLS_PER_DAY` if other programs or instances share the address. `SNOW_DEPTH_SOURCES`
  switches measuring networks off ([ADR-0043](adr/0043-weather-from-several-sources.md)).
- **TLS:** terminated by the existing reverse proxy (see above).
