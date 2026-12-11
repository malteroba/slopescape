# SlopeScape

Interactive 3D model of real ski areas in the browser – built from free and open
data only. Search a ski area, and SlopeScape renders its terrain (Copernicus DEM
GLO-30) with a map texture (OpenStreetMap, OpenTopoMap, orthophotos) in
Three.js. Rotate, zoom and fly the camera with mouse or keyboard.

[![CI](https://github.com/malteroba/slopescape/actions/workflows/ci.yml/badge.svg)](https://github.com/malteroba/slopescape/actions/workflows/ci.yml)
[![Docker](https://github.com/malteroba/slopescape/actions/workflows/docker.yml/badge.svg)](https://github.com/malteroba/slopescape/actions/workflows/docker.yml)
![status](https://img.shields.io/badge/status-early%20development-orange)

## Quick Start

**Docker** (API + frontend in one image):

```sh
docker run -d -p 3000:3000 -v slopescape-data:/data ghcr.io/malteroba/slopescape:latest
# → http://localhost:3000   (or build locally: docker build -t slopescape .)
```

Or as a Docker Compose service behind a reverse proxy that terminates TLS:

```yaml
services:
    slopescape:
        image: ghcr.io/malteroba/slopescape:latest
        restart: unless-stopped
        ports: ['127.0.0.1:3000:3000']
        volumes: ['slopescape-data:/data']
        environment:
            TILE_USER_AGENT: SlopeScape/0.1 (+https://your-instance.example)
volumes:
    slopescape-data:
```

Colours, opacities and line widths of pistes and lifts can be changed without a
rebuild: copy
[`apps/frontend/public/rendering-style.json`](apps/frontend/public/rendering-style.json),
edit it and mount it with
`- ./rendering-style.json:/app/public/rendering-style.json:ro`
([details](specs/06-rendering.md#rendering-style)).

**Development** (Node 24, npm workspaces):

```sh
npm install
npm run dev     # backend :3000 + frontend :5173
npm test
```

Deep link a region: `?skiArea=<OpenSkiData id>` or
`?bbox=west,south,east,north`.

## Repository

| Path                 | Content                                                                       |
| -------------------- | ----------------------------------------------------------------------------- |
| `apps/backend`       | Fastify API – terrain, textures, ski-area catalog (hexagonal architecture)    |
| `apps/frontend`      | Vite + Three.js app                                                           |
| `packages/contracts` | DTOs and binary terrain codec shared by both apps                             |
| `specs/`             | Specifications, ADRs, roadmap – start with [specs/README.md](specs/README.md) |

Deployment: [specs/09-deployment.md](specs/09-deployment.md). Contributor and
agent guidelines: [AGENTS.md](AGENTS.md).

## Data and Attribution

SlopeScape downloads data on demand and caches it locally. The data is **not**
covered by the code licence:

- **Terrain:** Copernicus DEM GLO-30 – © DLR e.V. 2010–2014 and © Airbus Defence
  and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and
  ESA; all rights reserved.
- **Map data:** © OpenStreetMap contributors, ODbL 1.0.
- **Ski areas, lifts, runs:** OpenSkiMap.org / OpenSkiData (derived from
  OpenStreetMap and Skimap.org), ODbL 1.0.
- **Map tiles:** per provider, shown in the app (e.g. OpenTopoMap CC BY-SA,
  basemap.at CC BY 4.0).

Details and usage policies:
[specs/05-data-sources.md](specs/05-data-sources.md).

## Licence

Code: [MIT](LICENSE) © 2026 Malte Schwitters.
