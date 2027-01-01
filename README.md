<p align="center">
  <img src="apps/frontend/public/logo.svg" alt="SlopeScape logo: low-poly ski area with lift and piste" width="420">
</p>

# SlopeScape

Interactive 3D model of real ski areas in the browser – built from free and open
data only. Search a ski area, and SlopeScape renders its terrain (national
elevation models merged by Mapterhorn, else Copernicus DEM GLO-30) as a low-poly
model with land cover, forests, rocks, water, roads, buildings, lifts and runs
from OpenStreetMap and OpenSkiData in Three.js; aerial images and OpenTopoMap
are available as alternative textures through the URL (`?texture=aerial`,
`?texture=topo`), and the layer panel can colour the terrain by slope angle or
by the forecast air temperature. Flags name peaks and villages; pins mark lift
stations, restaurants and huts, and on request ski services (shops, rentals,
schools), medical places (doctors, pharmacies, defibrillators, mountain rescue),
bus stops, train stations and parking. Chairs and gondolas hang on the lifts
near the camera. Hover or tap a lift, run, restaurant, ski service, medical
place or stop for its details, e.g. a run's elevation profile or a bus stop's
lines, or search for it by name. Rotate, zoom and fly the camera with mouse,
touch or keyboard; a compass shows where you are looking. To find a ski area,
browse all of them as a list or on a map, filtered and sorted by country, snow
reliability, run length, lifts or elevation, and mark your favourites with a
star. The details of a ski area show how reliable its natural snow is, the
measured snow depth of a station nearby and a weather forecast. Light and dark
mode, units, terrain height and graphics quality are in the settings.

[![CI](https://github.com/malteroba/slopescape/actions/workflows/ci.yml/badge.svg)](https://github.com/malteroba/slopescape/actions/workflows/ci.yml)
[![Docker](https://github.com/malteroba/slopescape/actions/workflows/docker.yml/badge.svg)](https://github.com/malteroba/slopescape/actions/workflows/docker.yml)

## Quick Start

**Docker** (API + frontend in one image):

```sh
docker run -d -p 3000:3000 -v slopescape-data:/data ghcr.io/malteroba/slopescape:latest
# → http://localhost:3000   (or build locally: docker build -t slopescape .)
```

Or as a Docker Compose service behind a reverse proxy that terminates TLS: copy
[`examples/compose.yaml`](examples/compose.yaml) and the folder
[`examples/legal/`](examples/legal/) next to each other onto the server, adapt
them and start it. The file explains the most important settings.

```sh
mkdir data && sudo chown 1000:1000 data   # the container runs as user node (uid 1000)
docker compose up -d
```

The cache lives in `./data` next to the `compose.yaml`, so it survives updates
and can be filled from outside (see
[Pre-caching OSM data](#pre-caching-osm-data)). Beside it,
`./data/slopescape.db` collects the measured snow depths; it cannot be loaded
again, so back it up.

All settings are environment variables with defaults, listed in
[specs/10-configuration.md](specs/10-configuration.md).

Colours, sizes and other rendering parameters (terrain, land cover, runs, lifts,
…) can be changed without a rebuild: copy
[`apps/frontend/public/rendering-style.json`](apps/frontend/public/rendering-style.json),
edit it and mount it with
`- ./rendering-style.json:/app/public/rendering-style.json:ro`
([details](specs/06-rendering.md#rendering-style)).

**Development** (Node 26, npm workspaces):

```sh
npm install
npm run dev     # backend :3000 + frontend :5173
npm test
```

Deep link a region: `?skiArea=<OpenSkiData id>` or
`?bbox=west,south,east,north`. The layer panel keeps its choices in the URL:
`?texture=<mode>`, `?runs=<category,…>`, `?objects=<category,…>` and
`?labels=<category,…>` (e.g.
`?labels=peaks,places,restaurants,ski-services,lift-stations`).

## Legal notice and privacy policy

A public instance needs a legal notice (Impressum) and a privacy policy. Put
them as Markdown into the folder `legal/` that the
[Compose example](examples/compose.yaml) mounts, `./legal/legal-notice.md` and
`./legal/privacy.md` (without that mount: `./data/legal/`); the app links each
page only while its file exists and serves it at `/legal/legal-notice` and
`/legal/privacy`. Templates for operators in Germany, with placeholders to fill
in: [examples/legal/](examples/legal/). If you already host these pages
elsewhere, set `LEGAL_NOTICE_URL` and `PRIVACY_URL` instead; a URL wins over a
file.

## Pre-caching OSM data

Map layers (buildings, land cover, trees, …) come from OpenStreetMap. Without a
cache the server asks the Overpass API for every new region, which is slow and
rate-limited. Instead, build the cache from a
[Geofabrik](https://download.geofabrik.de/) extract on a machine with enough
memory (needs [osmium-tool](https://osmcode.org/osmium-tool/) and ~3× the
extract size in RAM and disk, see
[ADR-0020](specs/adr/0020-osm-tile-cache-from-extracts.md)):

```sh
sudo apt install osmium-tool
npm install
npm run import:skidata -w apps/backend                  # ski-area catalog: decides which tiles are needed
npm run import:osm -w apps/backend -- europe/austria   # 780 MB download
npm run import:osm -w apps/backend -- europe/alps      # 2.3 GB download, whole Alpine region
npm run import:osm -w apps/backend -- https://download.geofabrik.de/europe/norway-latest.osm.pbf
npm run import:osm -w apps/backend -- path/to/region.osm.pbf  # needs path/to/region.poly next to it
```

To import many regions unattended, list them in `imports.txt` in the repository
root (one Geofabrik region per line, e.g. `europe/norway`; not under version
control; [`import.sample.txt`](import.sample.txt) is a list to start from) and
run:

```sh
./imports.sh
```

It marks finished lines with `*`, skips them on the next run and deletes their
downloads (except `europe/alps`, see `keep` in the script).

The result is written to `apps/backend/.cache/osm/`, so a local `npm run dev`
uses it right away. Then copy it into the `data` folder next to the server's
`compose.yaml` (only new and changed files are transferred):

```sh
rsync -a --info=progress2 apps/backend/.cache/osm/ user@server:/srv/slopescape/data/osm/
ssh user@server 'sudo chown -R 1000:1000 /srv/slopescape/data/osm'
```

- Run the import with the version that is deployed: the cache keys contain a
  hash of the layer definitions, newer or older layers ignore the files.
- Only tiles with ski areas and completely inside the extract boundary are
  written; regions at its edge still query Overpass for the rest. Several
  extracts can be imported one after another (not in parallel).
- Downloads are kept in `apps/backend/.osm-extracts/`; delete a file there to
  download a newer extract. Details:
  [apps/backend/README.md](apps/backend/README.md#osm-extract-import).

## Repository

| Path                 | Content                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| `apps/backend`       | Fastify API – terrain, textures, ski-area catalog (hexagonal architecture)    |
| `apps/frontend`      | Vite + Three.js app                                                           |
| `packages/contracts` | DTOs and binary terrain codec shared by both apps                             |
| `specs/`             | Specifications, ADRs, roadmap – start with [specs/README.md](specs/README.md) |

Found a bug, missing a feature or know a further open data source?
[Open an issue](https://github.com/malteroba/slopescape/issues/new/choose); the
forms ask for what is needed.

Deployment: [specs/09-deployment.md](specs/09-deployment.md). Contributor and
agent guidelines: [AGENTS.md](AGENTS.md).

## Data and Attribution

SlopeScape downloads data on demand and caches it locally. The data is **not**
covered by the code licence:

- **Terrain:** [Mapterhorn](https://mapterhorn.com/) and its
  [sources](https://mapterhorn.com/attribution); as a fallback Copernicus DEM
  GLO-30 – © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018,
  provided under COPERNICUS by the European Union and ESA; all rights reserved.
- **Map data:** © OpenStreetMap contributors, ODbL 1.0.
- **Ski areas, lifts, runs:** OpenSkiMap.org / OpenSkiData (derived from
  OpenStreetMap and Skimap.org), ODbL 1.0.
- **Map of ski areas:** [Terrain Light](https://maps.eox.at) { Data ©
  OpenStreetMap contributors and others, Rendering © [EOX](https://eox.at) },
  drawn with [Leaflet](https://leafletjs.com) (BSD-2-Clause); country borders ©
  OpenStreetMap contributors, ODbL 1.0, via
  [Overture Maps](https://overturemaps.org).
- **Map tiles:** per provider, shown in the app (OpenTopoMap CC BY-SA 3.0;
  aerial imagery: basemap.at, Bayerische Vermessungsverwaltung, PNOA, ČÚZK,
  GKÚ/NLC and EOxCloudless 2016 CC BY 4.0, LGL Baden-Württemberg dl-de/by-2-0,
  Provinz Bozen CC0, IGN Licence Ouverte 2.0, swisstopo OGD, GUGiK free use,
  USGS public domain, GSI Japan PDL 1.0).
- **Weather forecast:** [Open-Meteo.com](https://open-meteo.com), CC BY 4.0; the
  free API is for non-commercial use only.
- **Snow depths**, CC BY 4.0 unless noted: WSL Institute for Snow and Avalanche
  Research [SLF](https://www.slf.ch), MeteoSwiss, GeoSphere Austria,
  Lawinenwarndienst des Landes Tirol, Lawinenwarndienst der Autonomen Provinz
  Bozen, Lawinenwarndienst Kärnten, Amt der Kärntner Landesregierung, Land
  Salzburg, Lawinenwarndienst Salzburg, Lawinenwarndienst Steiermark, Amt der
  Steiermärkischen Landesregierung, Hydrographischer Dienst Tirol,
  Meteotrentino, Deutscher Wetterdienst, SMHI, ČHMÚ, Agenzia ItaliaMeteo
  (MeteoHub) with the regions of Italy, MET Norway, Datenquelle:
  [ehyd.gv.at](https://ehyd.gv.at); Météo-France (Licence Ouverte 2.0); USDA
  NRCS SNOTEL (US public domain);
  [NOAA GHCN-Daily](https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily),
  rounded to centimetres (CC0); ARPA Lombardia (CC0).

Details and usage policies:
[specs/05-data-sources.md](specs/05-data-sources.md).

## Licence

Code: [MIT](LICENSE) © 2026 Malte Schwitters.

Icons: [Font Awesome Free](https://fontawesome.com) by Fonticons, Inc. – icons
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), code MIT
([licence](https://fontawesome.com/license/free)).

Font: [Roboto](https://github.com/googlefonts/roboto-classic), © 2011 The Roboto
Project Authors,
[SIL Open Font License 1.1](apps/frontend/src/assets/fonts/OFL.txt).
