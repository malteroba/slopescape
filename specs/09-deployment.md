# 09 – Deployment

SkiMap ships as **one Docker image** ([ADR-0009](adr/0009-single-docker-image.md)): the Fastify
backend serves the API under `/api/v1` and the built frontend under `/`.

## Build and Run

```sh
docker build -t skimap .
docker run -d --name skimap -p 3000:3000 -v skimap-data:/data skimap
```

Open `http://localhost:3000`. The ski-area search answers `503` until the first catalog import has
finished (≈ 20 s, downloads ≈ 50 MB from OpenSkiData); later starts load the catalog from `/data`.

## Image

| Stage | Content |
|-------|---------|
| `build` | `npm ci` + `npm run build` of backend (tsdown) and frontend (Vite) |
| `runtime-deps` | `npm ci --omit=dev --workspace apps/backend` – backend runtime dependencies only (`@skimap/contracts` is bundled) |
| final (`node:24-slim`) | `dist/main.mjs`, `node_modules/`, frontend in `public/`; runs as user `node`; ≈ 300 MB |

- `VOLUME /data` holds the cache (`CACHE_DIR`): DEM tiles, map tiles, textures, ski-area catalog.
  Keep it across deployments, otherwise every region is a cold start again.
- `HEALTHCHECK` calls `GET /api/v1/health`.
- `SIGTERM` closes the server gracefully (open requests finish, import scheduler stops).
- Logs are JSON lines on stdout (pino).

## Configuration

All backend variables from [apps/backend/README.md](../apps/backend/README.md) apply. The image
sets:

| Variable | Value in image |
|----------|----------------|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | `3000` |
| `CACHE_DIR` | `/data` |
| `STATIC_DIR` | `/app/public` |

## HTTP Caching

| Path | `Cache-Control` |
|------|-----------------|
| `/assets/*` (content-hashed by Vite) | `public, max-age=31536000, immutable` |
| `/`, `index.html`, other static files | `no-cache` (revalidated with ETag) |
| API | per endpoint, see [04-api.md](04-api.md) |

## Before Going Public

- **Licences:** serving the derived OpenSkiData catalog publicly (search API) is a distribution of
  a derived database under ODbL 1.0 → share-alike obligations (see [open-questions.md](open-questions.md) Q3).
  Attributions are shown in the UI.
- **Usage policies:** tile providers and the Copernicus bucket are requested on cache misses only;
  a public instance should add rate limiting (not implemented yet).
- **TLS:** terminate HTTPS in front of the container (hosting platform or reverse proxy).
