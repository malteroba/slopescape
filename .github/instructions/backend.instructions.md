---
applyTo: "apps/backend/**"
---

# Backend (Fastify, Node.js 24)

- Specs: `specs/02-architecture.md` (backend ports), `specs/03-domain-model.md`, `specs/04-api.md`,
  `specs/05-data-sources.md`.
- Layout: `src/domain`, `src/application/{ports/in,ports/out,services}`,
  `src/adapters/{in/http,out/copernicus,out/overpass,out/cache}`, `src/config`, `src/main.ts`.
- HTTP adapter: validate query params with zod, map to domain value objects, call a driving port,
  map result to DTO / binary via `@skimap/contracts`. Map domain errors to RFC 9457
  problem+json in one central error handler (table in `specs/04-api.md`).
- Copernicus adapter: use `geotiff` `fromUrl` with windowed `readRasters`; derive geometry from the
  GeoTIFF geo-transform; treat 403/404 tiles as ocean (0 m) per spec; cache via the `BlobCache` port.
- Elevation math (mosaic, resample, NoData fill, grid spec) belongs in `domain/`, not in adapters.
- Inject logger (pino from Fastify) and `Clock` into adapters/services that need them.
- Config via env vars (`PORT`, `CACHE_DIR`, `COPERNICUS_BASE_URL`, `OVERPASS_URL`,
  `MAX_REGION_AREA_KM2`, `MAX_GRID_SIZE`), parsed in `src/config`, documented in the backend README.
