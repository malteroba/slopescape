---
applyTo: 'apps/backend/**'
---

# Backend (Fastify, Node.js 26)

- Specs: `specs/02-architecture.md` (backend ports), `specs/03-domain-model.md`,
  `specs/04-api.md`, `specs/05-data-sources.md`.
- Layout: `src/domain`, `src/application/{usecases,ports,services}`,
  `src/adapters/{in/http,in/scheduler}`, `src/adapters/out/<capability>` for
  interchangeable sources of the same kind (`elevation`, `snow-depth`,
  `weather-forecast`), otherwise `src/adapters/out/<technology>` (`openskidata`,
  `overpass`, `osmium`, `xyz`, `sharp`, `sqlite`, `filesystem`, `blobcache`,
  `http`, `logging`, `static`), `src/config`, `src/main.ts`.
- HTTP adapter: validate query params with zod, map to domain value objects,
  call a use case (`execute`), map result to DTO / binary via
  `@slopescape/contracts`. Map domain errors to RFC 9457 problem+json in one
  central error handler (table in `specs/04-api.md`).
- Elevation adapters implement `ElevationSource` (ADR-0022, ADR-0046).
  Copernicus: download each GLO-30 tile once into the `BlobCache`, read it with
  `geotiff` windowed `readRasters`; derive geometry from the GeoTIFF
  geo-transform; treat 403/404 tiles as ocean (0 m) per spec. Mapterhorn:
  Terrarium WebP tiles; throw `ElevationDataUnavailableError` on errors, so the
  use case can fall back for a short time.
- Elevation math (mosaic, resample, NoData fill, grid spec) belongs in
  `domain/`, not in adapters.
- OpenSkiData adapter: read the GeoJSON line by line (one feature per line;
  never `JSON.parse` the whole file), validate features with zod, skip invalid
  ones with a counted warning. Country filter, extent, `deriveRegionBox`, stable
  IDs and search ranking are domain/application logic, not adapter logic.
- Weather adapters (ADR-0043): a snow network implements `SnowDepthSource` with
  its coverage box and publishing interval and passes on the operator's stable
  station ids. It is read by the regular collection only, never for a visitor;
  the values are shown from the database (ADR-0055). Its past winters come from
  a `SnowDepthArchive`, which must give a station the same id; Open-Meteo stays
  within its `CallBudget` and pauses after 429 instead of retrying
  (NFR-RESIL-002).
- Database (ADR-0055): schema changes are a further SQL file in `migrations/`;
  never change a released one. SQL only in `src/adapters/out/sqlite`.
- External HTTP: timeouts + retry with exponential backoff and jitter on
  429/502/503/504 (NFR-RESIL-001).
- Inject the `Logger` port (one `ConsoleLogger` from `main.ts`, ADR-0017) into
  adapters/services that need it. Adapters that need time take a
  `now: () => number = Date.now` parameter; add a `Clock` port only when
  domain/application need the time.
- Config via env vars (e.g. `PORT`, `CACHE_DIR`, `ELEVATION_SOURCES`,
  `OVERPASS_URLS`, `MAX_REGION_AREA_KM2`), parsed in `src/config`; the full list
  with defaults is in `specs/10-configuration.md` – keep it in sync.
