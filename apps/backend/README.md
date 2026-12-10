# @skimap/backend

Fastify API that serves Copernicus DEM terrain for a bounding box. Architecture
and API contracts: [`specs/02-architecture.md`](../../specs/02-architecture.md),
[`specs/04-api.md`](../../specs/04-api.md).

## Scripts

Run from the repository root:

| Command                         | Purpose                                                       |
| ------------------------------- | ------------------------------------------------------------- |
| `npm run dev`                   | Backend (`tsx watch`, port 3000) + frontend with `/api` proxy |
| `npm run dev -w apps/backend`   | Backend only                                                  |
| `npm run build -w apps/backend` | Bundle to `dist/` (tsdown)                                    |
| `npm run start -w apps/backend` | Run the built bundle                                          |

## Configuration

All settings are environment variables, parsed and validated in `src/config/`
(zod).

| Variable              | Default                                       | Description                                                        |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------------ |
| `PORT`                | `3000`                                        | HTTP port                                                          |
| `HOST`                | `127.0.0.1`                                   | Bind address (`0.0.0.0` in containers)                             |
| `COPERNICUS_BASE_URL` | `https://copernicus-dem-30m.s3.amazonaws.com` | Base URL of the Copernicus GLO-30 COG bucket                       |
| `CACHE_DIR`           | `.cache`                                      | Directory for cached DEM tiles (relative to the working directory) |
| `MAX_REGION_AREA_KM2` | `400`                                         | Largest accepted bbox; larger requests return 422                  |
| `MAX_GRID_SIZE`       | `1024`                                        | Upper limit for the terrain grid per axis (16–4096)                |

## Cache

DEM tiles are downloaded once (~20–50 MB each) and stored under
`$CACHE_DIR/copernicus-glo30/`. Missing tiles (sea, 404/403) are stored as empty
markers. Cached regions work offline; delete the directory to force a cold
start.
