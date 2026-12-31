# 10 – Configuration

All settings are environment variables. None is required: without any, the app runs with the defaults below.

- **Backend:** read once at the start and validated in `apps/backend/src/config/` (zod), so a change needs a restart and an
  invalid value stops the start with a message. A test keeps the tables complete.
- **Docker:** set them in `environment` of the `compose.yaml` ([example](../examples/compose.yaml)). The image
  brings some values of its own, see [Docker image](#docker-image).
- **Development:** copy `apps/backend/.env.example` to `apps/backend/.env` (gitignored). Variables of the real environment win.
- **Secrets:** `ADMIN_API_KEY` is one, `OVERPASS_URLS` can contain one (an API key in the path), and `MET_NORWAY_CLIENT_ID` is your own. Never commit them.
- Lists are separated by commas or spaces. Booleans take `true`/`false`, `1`/`0`, `yes`/`no` or `on`/`off`.

What most instances set: `TILE_USER_AGENT`, and for a public one the legal pages (files in `LEGAL_DIR`, or
`LEGAL_NOTICE_URL` and `PRIVACY_URL`), see [09 – Deployment](09-deployment.md).

## Backend

### Server

| Variable | Default | Description |
|----------|---------|-------------|
| `HOST` | `127.0.0.1` | Bind address; `0.0.0.0` makes the server reachable from outside |
| `PORT` | `3000` | HTTP port |
| `ADMIN_API_KEY` | – (off) | Key for the operator's endpoints, sent as `X-API-Key`, so far to [load a map layer again](04-api.md#post-apiv1ski-areasidlayerslayerrefresh); without it they do not exist ([ADR-0058](adr/0058-api-key-for-operator-endpoints.md)). Use a long random one, e.g. from `openssl rand -hex 32` |
| `STATIC_DIR` | – | Folder of the built frontend, served under `/`; without it only the API is served |

### Legal pages

[ADR-0034](adr/0034-operator-legal-pages.md)

| Variable | Default | Description |
|----------|---------|-------------|
| `LEGAL_DIR` | `.legal` | Folder of the operator's `legal-notice.md` and `privacy.md`, served at `/legal/<id>`; the menu links a page only if its file exists |
| `LEGAL_NOTICE_URL` | – | Legal notice hosted elsewhere; wins over the file, and `/legal/legal-notice` redirects there |
| `PRIVACY_URL` | – | Privacy policy hosted elsewhere; wins over the file, and `/legal/privacy` redirects there |

### Limits

| Variable | Default | Description |
|----------|---------|-------------|
| `MAX_REGION_AREA_KM2` | `400` | Largest region a request may ask for; larger ones get a `422`. Also limits the longest side to 2.5 × its square root (50 km) |
| `MAX_GRID_SIZE` | `1024` | Most points of the terrain grid per axis (16–4096) |
| `MAX_TEXTURE_SIZE` | `8192` | Longest side of a texture in pixels (256–8192) |

### Data sources

[05 – Data Sources](05-data-sources.md)

| Variable | Default | Description |
|----------|---------|-------------|
| `TILE_USER_AGENT` | `SlopeScape/0.1 (+https://github.com/malteroba/slopescape)` | User-Agent of the requests for map tiles, elevation tiles and OpenStreetMap data; usage policies ask for one that names your instance (URL or contact) |
| `ELEVATION_SOURCES` | `mapterhorn,copernicus-glo30` | Elevation sources, finest first; the first one that covers the whole region and can be reached is used, and `copernicus-glo30` must be the last ([ADR-0046](adr/0046-mapterhorn-elevation.md)) |
| `MAPTERHORN_URL` | `https://tiles.mapterhorn.com` | Server of the elevation tiles (`/{z}/{x}/{y}.webp`), e.g. a copy of your own |
| `COPERNICUS_BASE_URL` | `https://copernicus-dem-30m.s3.amazonaws.com` | Copernicus GLO-30 bucket |
| `OVERPASS_URLS` | `https://overpass-api.de/api/interpreter,`<br>`https://overpass.private.coffee/api/interpreter` | Overpass endpoints for the map layers, tried in order; one request at a time, and an endpoint that answers `429` pauses for at least 30 s |
| `BASE_MAP_DELIVERY` | `backend` | Images of the map of ski areas: `backend` loads and caches them on this server. `direct` lets the browsers load them from EOX, which saves upload and disk space, but EOX then sees the visitors' IP addresses: mention it in the privacy policy ([ADR-0039](adr/0039-ski-area-map-with-leaflet.md)) |
| `OPEN_METEO_URL` | `https://api.open-meteo.com` | Weather forecast; free for non-commercial instances only, see [Data Sources](05-data-sources.md#5-weather--m11) |
| `OPEN_METEO_MAX_CALLS_PER_DAY` | `9000` | Forecast calls allowed in 24 h, three per ski area; the free terms allow fewer than 10,000 per IP address. Beyond it the forecast is not available |
| `MET_NORWAY_CLIENT_ID` | – | Client ID for the snow depths of Norway; without it `met-norway` is left out, everything else works. Free of charge, see [below](#client-id-of-met-norway) |
| `SNOW_DEPTH_ARCHIVE_ENABLED` | `true` | Import the past ten winters into the database from the archives in `SNOW_DEPTH_ARCHIVES`, in the background after the first start, then again after each winter and when an archive has a new edition; `false` switches all of them off. Independent of `SNOW_DEPTH_COLLECTION_ENABLED` ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) |
| `SNOW_DEPTH_ARCHIVES` | `all` | Archives to import, one after the other: `all`, also those that later versions add, or a list of `geosphere`, `slf`, `dwd`, `meteo-france`, `meteoswiss`, `ehyd`, `meteotrentino`, `avalanche-report`, `snotel`, `ghcn-daily`, `smhi`, `chmi`, `arpa-lombardia` and `met-norway`; except for `ehyd`, `ghcn-daily` and `arpa-lombardia`, which have no current values, only those of networks that are also in `SNOW_DEPTH_SOURCES`; empty: none. Winters already imported stay in the database when an archive is removed ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) |
| `SNOW_DEPTH_COLLECTION_ENABLED` | `true` | Read the stations around the ski areas into the database, at the start and every three hours, the networks that publish once a day (`dwd`, `meteo-france`, `smhi`, `chmi`, `met-norway`) at 11:00 UTC. The app shows only what is stored there ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) |
| `SNOW_DEPTH_SOURCES` | `slf,meteoswiss,geosphere,avalanche-report,meteotrentino,dwd,meteo-france,snotel,smhi,chmi,meteohub,met-norway` | Networks for measured snow depths, all that cover a ski area are used together; empty: none ([ADR-0043](adr/0043-weather-from-several-sources.md)) |

#### Client ID of MET Norway

The snow depths of Norway come from the Frost API of the Norwegian weather service, which asks every client to identify itself. The
ID is free of charge and belongs to the operator of the instance, so each needs one of their own:

1. Open <https://frost.met.no/auth/requestCredentials.html> and enter an email address. MET Norway keeps it and writes to it about
   maintenance and problems with the API.
2. The next page shows a client ID and a client secret. Keep both. The app only needs the **client ID**, never the secret.
3. Set it as `MET_NORWAY_CLIENT_ID`: with Docker as an environment variable of the container
   (`-e MET_NORWAY_CLIENT_ID=<client ID>`), for development in `apps/backend/.env` (not in Git).
4. Restart the server. It reads the current values and then imports the past ten winters in the background. The log names both as
   `met-norway`. Without the ID it says at the start that there are no snow depths from MET Norway; if the ID is wrong, the
   requests end with `401`.

### Ski-area catalog

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENSKIDATA_BASE_URL` | `https://tiles.openskimap.org` | Source of the OpenSkiData exports |
| `SKI_IMPORT_ENABLED` | `true` | Import the catalog at the start and then periodically |
| `SKI_IMPORT_INTERVAL_HOURS` | `6` | Time between two imports |
| `SKI_CATALOG_COUNTRIES` | – (all) | Only ski areas of these countries (ISO codes, e.g. `AT,CH`); applies from the next imported build on |
| `SKI_HIDE_CUT_NEIGHBOURS` | `true` | Leave out neighbouring ski areas that are not connected on skis and would be cut at the edge of the model ([ADR-0035](adr/0035-connected-ski-areas.md)) |

### Cache

The lifetimes are in days, fractions are allowed. They are checked when an entry is read, so a change also applies to what is
already cached; expired files are replaced when they are needed again
([ADR-0018](adr/0018-cache-age-checked-on-read.md)) and deleted after `CACHE_CLEANUP_DAYS`
([ADR-0057](adr/0057-delete-old-cache-files.md)). Layout of the folder: [backend README](../apps/backend/README.md#cache).

| Variable | Default | Description |
|----------|---------|-------------|
| `CACHE_DIR` | `.cache` | Folder of everything downloaded or computed; keep it across updates |
| `TERRAIN_CACHE_DAYS` | `30` | Finished terrain grids (`terrain/`) and Mapterhorn tiles (`mapterhorn/`) |
| `TEXTURE_CACHE_DAYS` | `30` | Finished textures (`textures/`) |
| `MAP_TILE_CACHE_DAYS` | `30` | Tiles of OpenTopoMap and the map of ski areas (`map-tiles/`); aerial images only end with `CACHE_CLEANUP_DAYS` |
| `MAP_LAYER_CACHE_DAYS` | `14` | Features of the map layers (`layers/`); expired ones are built again from the cached Overpass answers |
| `OSM_ELEMENTS_CACHE_DAYS` | `365` | Raw Overpass answers (`osm/`); a layer of one ski area can be loaded again earlier, see `ADMIN_API_KEY` |
| `CACHE_CLEANUP_DAYS` | `90` | Once a day, files older than this are deleted from the folders `textures/`, `terrain/`, `mapterhorn/`, `layers/` and `map-tiles/`; a folder with a longer lifetime above keeps them that long |
| `OSM_EXTRACT_DIR` | `.osm-extracts` | Downloads and intermediate files of `npm run import:osm`; not used by the server |

### Database

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_FILE` | `.data/slopescape.db` | SQLite file with the measured snow depths, created if missing ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)). No cache: it cannot be loaded again |

Relative paths start at the working directory, which is `apps/backend` for the npm scripts.

## Docker image

The image sets these, other defaults stay as above:

| Variable | Value in the image |
|----------|--------------------|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | `3000` |
| `CACHE_DIR` | `/data` |
| `DATABASE_FILE` | `/data/slopescape.db` |
| `LEGAL_DIR` | `/data/legal` |
| `STATIC_DIR` | `/app/public` |

## Frontend

Only for development and own builds; the Docker image needs none of them. Vite reads them from the environment or from
`apps/frontend/.env`.

| Variable | Default | Description |
|----------|---------|-------------|
| `FRONTEND_PORT` | `5173` | Port of the development server |
| `API_PROXY_TARGET` | `http://localhost:3000` | Backend to which the development server passes `/api/` and `/legal/` |
| `VITE_API_BASE_URL` | – (same origin) | Address of the backend, fixed at build time; an address on another origin needs a proxy that allows it (CORS), the backend does not |

Colours, sizes and other rendering parameters are not variables but a JSON file, see
[06 – Rendering](06-rendering.md#rendering-style).
