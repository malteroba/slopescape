---
applyTo: 'apps/backend/**'
---

# Backend (Fastify, Node.js 24)

- Specs: `specs/02-architecture.md` (backend ports), `specs/03-domain-model.md`,
  `specs/04-api.md`, `specs/05-data-sources.md`.
- Layout: `src/domain`, `src/application/{usecases,ports,services}`,
  `src/adapters/{in/http,in/scheduler,out/copernicus,out/openskidata,out/overpass,out/cache}`,
  `src/config`, `src/main.ts`.
- HTTP adapter: validate query params with zod, map to domain value objects,
  call a use case (`execute`), map result to DTO / binary via
  `@slopescape/contracts`. Map domain errors to RFC 9457 problem+json in one
  central error handler (table in `specs/04-api.md`).
- Copernicus adapter: use `geotiff` `fromUrl` with windowed `readRasters`;
  derive geometry from the GeoTIFF geo-transform; treat 403/404 tiles as ocean
  (0 m) per spec; cache via the `BlobCache` port.
- Elevation math (mosaic, resample, NoData fill, grid spec) belongs in
  `domain/`, not in adapters.
- OpenSkiData adapter: stream-parse GeoJSON (never `JSON.parse` the whole file),
  validate features with zod, skip invalid ones with a counted warning. Europe
  filter, extent, `deriveRegionBox`, stable IDs and search ranking are
  domain/application logic, not adapter logic.
- External HTTP: timeouts + retry with exponential backoff and jitter on
  429/502/503/504 (NFR-RESIL-001).
- Inject logger (pino from Fastify) into adapters/services that need it.
  Adapters that need time take a `now: () => number = Date.now` parameter; add a
  `Clock` port only when domain/application need the time.
- Config via env vars (`PORT`, `CACHE_DIR`, `COPERNICUS_BASE_URL`,
  `OVERPASS_URLS`, `OPENSKIDATA_BASE_URL`, `SKI_CATALOG_COUNTRIES`,
  `SKI_IMPORT_ENABLED`, `MAX_REGION_AREA_KM2`, `MAX_GRID_SIZE`), parsed in
  `src/config`, documented in the backend README.
