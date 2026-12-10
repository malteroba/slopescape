# Architecture

## Overview

```
┌──────────────────────── Browser ────────────────────────┐        ┌──────────────── Node.js ────────────────┐
│ apps/frontend (Vite + TS + Three.js)                     │  HTTP  │ apps/backend (Fastify + TS)             │
│                                                          │ ─────▶ │                                         │
│  UI / Three.js adapters ─▶ application ─▶ domain         │        │  HTTP adapter ─▶ application ─▶ domain  │
│                    ▲            │                        │        │                       │                 │
│                    └── ports ◀──┘ (HTTP terrain client)  │        │   ports ◀─────────────┘                 │
└──────────────────────────────────────────────────────────┘        │   ├─ Copernicus COG adapter ──▶ AWS S3  │
│   ├─ OpenSkiData import ──▶ openskimap  │
│   ├─ Overpass adapter ─────▶ OSM        │
│   └─ File cache adapter ──▶ .cache/     │
                                                                    └─────────────────────────────────────────┘
```

The backend fetches, clips, resamples and caches geodata and serves a compact
binary elevation grid. The frontend only renders. This keeps the browser free of
GeoTIFF parsing and multi-megabyte tile downloads (see [ADR-0004](adr/0004-server-side-terrain-processing.md)).

## Repository Layout (npm workspaces monorepo)

```
skimap/
├── AGENTS.md                      # agent instructions (tool-agnostic)
├── .github/
│   ├── copilot-instructions.md
│   └── instructions/              # path-scoped agent instructions
├── specs/                         # this documentation
├── package.json                   # workspaces root, shared scripts
├── tsconfig.base.json             # TypeScript ~6.0 (pinned for typescript-eslint)
├── vitest.config.ts               # test.projects: contracts, backend, frontend, architecture
├── eslint.config.mjs              # incl. hexagonal boundary rules
├── test/architecture/             # guards the ESLint architecture rules + test layout
├── packages/
│   └── contracts/                 # API contract: DTO types + binary terrain codec (no logic beyond (de)serialisation)
│       └── src/
├── apps/
│   ├── backend/
│   │   └── src/
│   │       ├── domain/            # pure model + domain services
│   │       ├── application/
│   │       │   ├── usecases/      # use case interfaces (driving ports)
│   │       │   ├── ports/         # repository/gateway interfaces (driven ports)
│   │       │   └── services/      # use case implementations
│   │       ├── adapters/
│   │       │   ├── in/http/       # Fastify routes, DTO mapping, validation
│   │       │   ├── in/scheduler/  # daily OpenSkiData import trigger
│   │       │   └── out/           # copernicus/, openskidata/, overpass/, cache/
│   │       ├── config/            # env parsing
│   │       └── main.ts            # composition root (wires adapters to ports)
│   └── frontend/
│       ├── index.html
│       └── src/
│           ├── domain/            # scene-independent model (projection, terrain mesh data, regions)
│           ├── application/
│           │   ├── usecases/
│           │   ├── ports/
│           │   └── services/
│           ├── adapters/
│           │   ├── in/
│           │   │   ├── ui/        # DOM controls (reset view, toggles)
│           │   │   ├── region/    # hard-coded region selector (M1), URL param reader
│           │   │   └── search/    # ski-area search box (M3)
│           │   └── out/           # http/ (terrain/texture client), three/ (renderer), dom/ (attribution)
│           └── main.ts            # composition root
```

## Hexagonal Rules (both apps)

1. **Dependency direction:** `adapters → application → domain`. Never the reverse.
2. **domain/** contains entities, value objects and pure functions.
   - No imports from `application/`, `adapters/`, frameworks, Node built-ins (`fs`, `http`),
     browser APIs (DOM, `fetch`, WebGL) or Three.js.
   - Allowed: TypeScript standard library, other domain modules.
3. **application/** contains use cases and port interfaces.
   - Driving ports (`usecases/`) describe what the outside world can ask the app to do.
   - Driven ports (`ports/`) describe what the app needs from the outside world.
   - Use cases depend only on domain and on port *interfaces*.
4. **adapters/** implement ports and translate between external formats and domain types.
   - Inbound adapters call driving ports. Outbound adapters implement driven ports.
   - Adapters MUST NOT contain business rules (e.g. bbox validation lives in domain).
5. **Composition root** (`main.ts`) is the only place that instantiates concrete adapters.
   Dependency injection is manual (constructor injection); no DI container.
6. **contracts package** is shared between frontend and backend for the wire format
   only. Domain types are *not* shared; each side maps DTOs to its own domain.
7. Enforced via ESLint (`eslint-plugin-boundaries` for layer/app dependencies,
   `no-restricted-imports` for frameworks in domain/application and three.js outside
   `adapters/out/three`), guarded by `test/architecture/boundaries.test.ts`.
8. Each app has `src/` and a mirrored `test/` (tests, `fakes/`, `fixtures/`). Aliases:
   `@/` → `src/`, `~/` → `test/`. Backend: `tsx` (dev), `tsdown` (build). Frontend: Vite
   with separate `vite.config.ts` and `vitest.config.ts`.

## Backend Ports

| Port | Kind | Responsibility | M1 Adapter |
|------|------|----------------|------------|
| `GetTerrainUseCase` | in | Return an `ElevationGrid` for a `BoundingBox` and options | `TerrainService` (via HTTP route `GET /api/v1/terrain`) |
| `GetRegionsUseCase` | in | List predefined regions | `RegionService` |
| `SearchSkiAreasUseCase` | in | Search the ski-area catalog by name; get a ski area by stable ID | M3: `SkiAreaSearchService` |
| `ImportSkiDataUseCase` | in | Rebuild catalog and per-area lifts/runs from OpenSkiData | M3: `SkiDataImportService`; called by `DailyImportScheduler` and a CLI script |
| `GetMapFeaturesUseCase` | in | Return lifts/pistes/huts/forests for a bbox | M4 |
| `ElevationTileSource` | out | Read elevation samples of a DEM tile for a window | `CopernicusCogTileSource` (geotiff.js, HTTP range requests) |
| `SkiDataSource` | out | Stream ski areas, lifts, runs of the upstream dataset; report build version | M3: `OpenSkiDataGeoJsonSource` (streaming JSON parser) |
| `SkiAreaCatalog` | out | Load/store the derived ski-area catalog and per-area lifts/runs | M3: `BlobCacheSkiAreaCatalog` (in-memory index loaded from `BlobCache`) |
| `MapFeatureSource` | out | Query OSM features (huts, forests) in a bbox | M4: `OverpassMapFeatureSource` (retry, backoff, mirrors) |
| `GetTextureUseCase` | in | Return a map texture image exactly covering a bbox | M2: `TextureService` |
| `TextureSource` | out | Deliver raster imagery for a bbox at a resolution | M2: `XyzTileTextureSource` (configurable per provider) |
| `BlobCache` | out | Get/put binary blobs by key with optional TTL | `FileSystemBlobCache` |
| `RegionCatalog` | out | Provide predefined regions | `StaticRegionCatalog` |
| `Clock` | out | Current time (testable TTL) | `SystemClock` |

## Frontend Ports

| Port | Kind | Responsibility | Adapter(s) |
|------|------|----------------|------------|
| `SelectRegionUseCase` | in | Validate a selected bbox, load its terrain and show it | implemented by `RegionViewerService`; called by `HardcodedRegionSelector` (M1) → `SkiAreaSearchBox` / `UrlRegionSelector` (M3) |
| `SearchSkiAreasQuery` | in | Search ski areas by name for autocomplete | `SkiAreaSearchService`; called by `SkiAreaSearchBox` |
| `CameraCommands` | in | Reset view etc. | `RegionViewerService`; called by `DomControls` |
| `SkiAreaCatalogRepository` | out | Search ski areas / get one by ID | M3: `HttpSkiAreaCatalogRepository` |
| `TerrainRepository` | out | Fetch an elevation grid | `HttpTerrainRepository` (uses contracts codec) |
| `TextureRepository` | out | Fetch a texture image for a bbox + provider | M2: `HttpTextureRepository` |
| `SceneRenderer` | out | Display a `TerrainModel`, manage camera | `ThreeSceneRenderer` |
| `AttributionView` | out | Display data attributions | `DomAttributionView` |

## Cross-Cutting

- **Configuration:** `apps/backend/src/config` parses `process.env` into a typed,
  validated config object (zod). Frontend uses Vite `import.meta.env` (`VITE_API_BASE_URL`).
- **Errors:** domain errors are typed classes (`InvalidBoundingBoxError`,
  `RegionTooLargeError`, `ElevationDataUnavailableError`). The HTTP adapter maps
  them to RFC 9457 problem+json responses.
- **Logging:** Fastify's pino logger, injected into adapters; domain does not log.
- **Dev setup:** Vite dev server proxies `/api` to the backend.

## Technology

| Concern | Choice |
|---------|--------|
| Runtime | Node.js 24 LTS |
| Language | TypeScript (strict), ESM only |
| Backend HTTP | Fastify |
| GeoTIFF reading | `geotiff` (geotiff.js) – supports COG range requests |
| Validation | zod |
| Frontend build | Vite |
| 3D | Three.js (`OrbitControls` / `MapControls`) |
| Region selection (M3) | Ski-area search, plain DOM autocomplete; no 2D map library ([ADR-0007](adr/0007-ski-area-search-replaces-2d-map.md)) |
| Large JSON import | Streaming JSON parser (e.g. `stream-json`), only inside `adapters/out/openskidata` |
| Tests | Vitest |
| Lint/format | ESLint (typescript-eslint) + Prettier |
