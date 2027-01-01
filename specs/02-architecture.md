# Architecture

## Overview

```
┌──────────────────────── Browser ────────────────────────┐        ┌───────────────── Node.js ─────────────────┐
│ apps/frontend (Vite + TS + Three.js)                    │  HTTP  │ apps/backend (Fastify + TS)               │
│                                                         │ ─────▶ │                                           │
│ UI / Three.js adapters ─▶ application ─▶ domain         │        │ HTTP adapter ─▶ application ─▶ domain     │
│                    ▲            │                       │        │                      │                    │
│                    └── ports ◀──┘ (HTTP client)         │        │   ports ◀────────────┘                    │
│                                                         │        │   ├─ elevation adapters ──▶ Mapterhorn, S3│
│                                                         │        │   ├─ OpenSkiData import ──▶ openskimap.org│
│                                                         │        │   ├─ Overpass adapter ────▶ OpenStreetMap │
│                                                         │        │   ├─ map tile adapters ───▶ aerial, topo  │
│                                                         │        │   ├─ weather adapters ────▶ Open-Meteo, … │
│                                                         │        │   └─ file cache adapter ──▶ .cache/       │
└─────────────────────────────────────────────────────────┘        └───────────────────────────────────────────┘
```

The backend fetches, clips, resamples and caches geodata and serves a compact
binary elevation grid. The frontend only renders. This keeps the browser free of
GeoTIFF parsing and multi-megabyte tile downloads (see [ADR-0004](adr/0004-server-side-terrain-processing.md)).

## Repository Layout (npm workspaces monorepo)

```
slopescape/
├── AGENTS.md                      # agent instructions (tool-agnostic)
├── .claude/skills/                # procedures for recurring tasks of agents, some by third parties (see its README.md)
├── .github/
│   ├── ISSUE_TEMPLATE/            # issue forms: problems (3D model, app), new data source, feature request
│   ├── copilot-instructions.md
│   └── instructions/              # path-scoped agent instructions
├── specs/                         # this documentation
├── package.json                   # workspaces root, shared scripts
├── tsconfig.base.json             # TypeScript ~6.0 (pinned for typescript-eslint)
├── vitest.config.ts               # test.projects: contracts, backend, frontend, architecture
├── eslint.config.mjs              # incl. hexagonal boundary rules
├── knip.json                      # unused files, dependencies and exports
├── test/architecture/             # guards the ESLint architecture rules + test layout
├── packages/
│   └── contracts/                 # API contract: DTO types + binary terrain codec (no logic beyond (de)serialisation)
│       └── src/
├── apps/
│   ├── backend/
│   │   ├── migrations/            # SQL files that build the database schema (ADR-0055)
│   │   └── src/
│   │       ├── domain/            # pure model + domain services
│   │       ├── application/
│   │       │   ├── usecases/      # one class per use case (driving side)
│   │       │   ├── ports/         # repository/gateway interfaces (driven ports)
│   │       │   └── services/      # logic/state shared by several use cases
│   │       ├── adapters/
│   │       │   ├── in/http/       # Fastify routes, DTO mapping, validation, static frontend (STATIC_DIR)
│   │       │   ├── in/scheduler/  # periodic OpenSkiData import, regular snow depths, daily cache cleanup
│   │       │   └── out/           # sources of the same kind by capability: elevation/, snow-depth/, weather-forecast/; others by technology: openskidata/, overpass/, osmium/, xyz/, sharp/, sqlite/, filesystem/, blobcache/, http/, logging/, static/
│   │       ├── config/            # env parsing
│   │       ├── main.ts            # composition root (wires adapters to ports)
│   │       ├── *-composition.ts, map-layers.ts  # parts of it, shared with the CLI scripts
│   │       └── import-osm.ts, import-skidata.ts  # CLI scripts
│   └── frontend/
│       ├── index.html
│       └── src/
│           ├── domain/            # scene-independent model in folders by topic (terrain/, map-data/, map-features/, ski/, …; see 03)
│           ├── application/
│           │   ├── usecases/
│           │   ├── ports/
│           │   ├── services/
│           │   └── layers/        # one MapLayer per map layer (lifts, runs, forest, …)
│           ├── adapters/
│           │   ├── in/
│           │   │   ├── ui/        # DOM controls (search box, menu, settings, list and map of ski areas, texture selector, category toggles)
│           │   │   └── url/       # URL region selector (?skiArea=, ?bbox=, ?view=ski-areas, redirect)
│           │   └── out/           # http/ (data clients), three/ (renderer), dom/ (views), canvas/, storage/, url/ (URL state), worker/ (layer geometry)
│           ├── main.ts            # composition root
│           └── *-composition.ts   # parts of it: viewer state, scene, region, layer panel, ski areas, phone layout
```

## Hexagonal Rules (both apps)

1. **Dependency direction:** `adapters → application → domain`. Never the reverse.
2. **domain/** contains entities, value objects and pure functions.
   - No imports from `application/`, `adapters/`, frameworks, Node built-ins (`fs`, `http`),
     browser APIs (DOM, `fetch`, WebGL) or Three.js.
   - Allowed: TypeScript standard library, other domain modules.
3. **application/** contains use cases, driven port interfaces and shared services.
   - `usecases/`: one class per use case (`GetTerrainUseCase`, `SelectRegionUseCase`, …) with a
     single public `execute(...)` method. Its public surface *is* the driving port; there is
     no separate interface. Collaborators are private constructor parameters.
   - `ports/`: interfaces describing what the app needs from the outside world (driven ports).
   - `services/`: classes with logic or state shared by **several** use cases (e.g. the
     currently shown terrain model in the frontend). Logic used by one use case stays in it;
     pure rules belong in `domain/`. The folder only exists once there is a shared service.
   - Use cases and services depend only on domain, other application classes and port
     *interfaces*.
4. **adapters/** implement ports and translate between external formats and domain types.
   - Inbound adapters receive use case instances via constructor and call `execute`; they
     import them with `import type` only. Test doubles for a use case are typed as
     `Pick<XUseCase, 'execute'>` (private members make class types nominal).
   - Outbound adapters implement driven ports.
   - Adapters MUST NOT contain business rules (e.g. bbox validation lives in domain).
5. **Composition root** (`main.ts` and the files next to it in `src/`) is the only place that instantiates concrete adapters.
   Dependency injection is manual (constructor injection); no DI container.
6. **contracts package** is shared between frontend and backend for the wire format
   only. Domain types are *not* shared; each side maps DTOs to its own domain.
7. Enforced via ESLint (`eslint-plugin-boundaries` for layer/app dependencies,
   `no-restricted-imports` for frameworks in domain/application and three.js outside
   `adapters/out/three`), guarded by `test/architecture/boundaries.test.ts`.
8. Each app has `src/` and a mirrored `test/` (tests, `fakes/`, `fixtures/`). Aliases:
   `@/` → `src/`, `~/` → `test/`. Backend: `tsx` (dev), `tsdown` (build). Frontend: Vite
   with separate `vite.config.ts` and `vitest.config.ts`.

## Backend Use Cases

| Use case | Responsibility | Called by |
|----------|----------------|-----------|
| `GetTerrainUseCase` | Return an `ElevationGrid` for a `BoundingBox` and options from the first `ElevationSource` (priority order) that covers the whole bbox; never mixes sources; a source that cannot be read is replaced for a short time ([ADR-0022](adr/0022-finer-regional-elevation-sources.md), [ADR-0046](adr/0046-mapterhorn-elevation.md)) | HTTP route `GET /api/v1/terrain` |
| `SearchSkiAreasUseCase` | M3: Search the ski-area catalog by name | HTTP route `GET /api/v1/ski-areas?q=` |
| `ListSkiAreasUseCase` | List all downhill ski areas with runs of the catalog (FR-SEARCH-015) | HTTP route `GET /api/v1/ski-areas/list` |
| `ListSnowDepthsUseCase` | The current snow depth of all listed ski areas from the stored values, kept for 5 min ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) | HTTP route `GET /api/v1/ski-areas/list` |
| `GetSkiAreaUseCase` | Get a ski area by stable ID | HTTP route `GET /api/v1/ski-areas/{id}` |
| `ImportSkiDataUseCase` | M3: Rebuild the catalog (M4: per-area lifts/runs) from OpenSkiData | `PeriodicImportScheduler`, CLI script |
| `GetTextureUseCase` | M2: Combine the base sources per pixel, the first one with imagery there ([ADR-0033](adr/0033-aerial-mosaic-per-pixel.md)), stitch + reproject tiles, encode and cache the texture; concurrent requests share one rendering, and only one is drawn at a time, as a large one takes several hundred megabytes | HTTP route `GET /api/v1/texture` |
| `GetBaseMapTileUseCase` | Get an image of the map behind the ski areas (FR-SEARCH-017, [ADR-0039](adr/0039-ski-area-map-with-leaflet.md)) | HTTP route `GET /api/v1/base-map/{z}/{x}/{y}.jpg` |
| `GetSkiAreaFeaturesUseCase` | M4: Return the lifts and runs of a ski area from the import | HTTP route `GET /api/v1/ski-areas/{id}/features` |
| `GetMapLayerUseCase` | M4: Query one map layer (e.g. buildings) from OSM for a bbox; one OSM query per layer and Web Mercator z12 tile, tile elements and region features cached; concurrent requests share one load ([ADR-0011](adr/0011-map-layers.md), [ADR-0016](adr/0016-one-overpass-query-per-layer.md), [ADR-0019](adr/0019-overpass-queries-on-a-tile-grid.md)) | HTTP route `GET /api/v1/layers/{layer}` |
| `RefreshMapLayerUseCase` | Load one map layer of a ski area from OSM again, whatever is cached, for the operator ([ADR-0058](adr/0058-api-key-for-operator-endpoints.md)) | HTTP route `POST /api/v1/ski-areas/{id}/layers/{layer}/refresh` |
| `GetWeatherForecastUseCase` | Forecast at the highest and the lowest point of a ski area, kept in memory for 2 h (FR-WEATHER-001) | HTTP route `GET /api/v1/ski-areas/{id}/forecast` |
| `GetSnowDepthUseCase` | Choose the stations of a ski area from the newest stored values (FR-WEATHER-002, [ADR-0043](adr/0043-weather-from-several-sources.md), [ADR-0055](adr/0055-snow-depths-in-sqlite.md)) | HTTP route `GET /api/v1/ski-areas/{id}/snow-depth` |
| `CleanUpCacheUseCase` | Delete old files from the cache folders that would grow without a limit ([ADR-0057](adr/0057-delete-old-cache-files.md)) | `CacheCleanupScheduler` |
| `CollectSnowDepthsUseCase` | Read the networks that are due and store the values of all stations around the ski areas ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) | `SnowDepthScheduler` |
| `ImportSnowDepthsUseCase` | Import the past winters of the networks from their archives, for the stations around the ski areas; again after each winter and with a new edition of an archive ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) | `SnowDepthScheduler`, after the current values |
| `RateSnowReliabilityUseCase` | Calculate the snow reliability of all ski areas from the stored winters and keep it in `SnowRatings`, if the ski areas or the past winters have changed (FR-SNOW-001, [ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md), [ADR-0056](adr/0056-snow-reliability-by-kriging.md)) | `SnowDepthScheduler`, before and after the import of past winters |
| `GetSnowSeasonUseCase` | This winter at the first station of `GetSnowDepthUseCase` with its past winters or those of a comparable one; without a current snow depth both of the station nearest to the runs (FR-SNOW-004) | HTTP route `GET /api/v1/ski-areas/{id}/snow-season` |
| `ListLegalPagesUseCase`, `GetLegalPageUseCase` | List the legal pages the operator has provided; get one: its configured URL, else its Markdown (FR-MENU-002/003, ADR-0034) | HTTP routes `GET /api/v1/legal`, `GET /legal/{id}` |
| `GetStatusUseCase` | State of background work for monitoring: queued/running OSM queries, paused Overpass endpoints, counts since start (via `OsmQueryMonitor`) | HTTP route `GET /api/v1/status` |
| `ImportOsmExtractUseCase` | Fill the OSM tile cache from a regional extract: every z12 tile of a ski area in the catalog inside the extract boundary × every map layer, same keys as Overpass answers (via `OsmTileCache`, [ADR-0020](adr/0020-osm-tile-cache-from-extracts.md)) | CLI script `npm run import:osm` |

## Backend Driven Ports

| Port | Responsibility | Adapter |
|------|----------------|---------|
| `ElevationSource` | `id`, `attribution`, `verticalDatum`, `nativeResolution`; `readRegion(bbox, target)`: the whole target grid (smaller if the data is coarser), `undefined` unless the source covers every sample with valid data, or an `ElevationDataUnavailableError` if it cannot be read ([ADR-0022](adr/0022-finer-regional-elevation-sources.md)) | `MapterhornElevationSource` (Terrarium WebP tiles, zoom by target spacing, gaps from lower zooms, cached via `BlobCache`), `CopernicusElevationSource` (GLO-30 tiles mosaicked, full tile cached via `BlobCache`; covers every region, ocean = 0 m) |
| `SkiDataSource` | Stream ski areas, lifts, runs of the upstream dataset; report build version | M3: `OpenSkiDataGeoJsonSource` (streaming JSON parser) |
| `SkiAreaCatalog` | Load/store the derived ski-area catalog and per-area lifts/runs | M3: `BlobCacheSkiAreaCatalog` (in-memory index loaded from `BlobCache`) |
| `SkiFeatureStore` | Load the per-ski-area lifts and runs written by the import | M4: `BlobCacheSkiFeatureStore` |
| `OsmElementSource` | Run an OSM query (selectors of one map layer) in a bbox | M4: `OverpassElementSource` (`OVERPASS_URLS`, one request at a time, slot check via `/api/status`, 429 pause ≥ 30 s, backoff, mirror fallback) |
| `MapTileSource` | `prefetchTile(z/x/y)`: load a tile into the cache; `readTile(z/x/y)`: one decoded Web Mercator raster tile, `undefined` if the provider has no imagery there; exposes coverage, max zoom, attribution | `XyzMapTileSource` (one instance per provider config, tiles cached via `BlobCache`, ≤ 2 parallel requests) |
| `BaseMapSource` | `readEncodedTile(z/x/y)`: a map image as the provider delivers it, for the map of ski areas (FR-SEARCH-017) | `XyzMapTileSource` (`TERRAIN_LIGHT`) |
| `ImageEncoder` | Encode a `RasterImage` (content type + file extension) | `SharpWebpEncoder` |
| `BlobCache` | Get/put binary blobs by key; `put` records the creation time, `get` takes an optional max age ([ADR-0018](adr/0018-cache-age-checked-on-read.md)) | `FileSystemBlobCache` (`<key>.meta.json` with `createdAt`; JSON and terrain grids compressed as `<key>.zst`, [ADR-0036](adr/0036-compressed-cache-entries.md)) |
| `CacheCleaner` | `deleteOlderThan(folder, age)`: delete the files of a cache folder written longer ago ([ADR-0057](adr/0057-delete-old-cache-files.md)) | `FileSystemBlobCache` |
| `OsmQueryMonitor` | `status()`: queued and running OSM queries, paused endpoints, completed/failed counts | `OverpassElementSource` |
| `OsmExtractSource` | Open a regional OSM extract: boundary polygon + elements matching selectors (with geometry) | `OsmiumExtractSource` (osmium-tool `tags-filter` + `export`, Geofabrik downloads) |
| `ElementSpool` | Group many OSM elements by bucket on disk | `FileSystemElementSpool` (NDJSON files) |
| `LegalPageStore` | `read(id)`: the operator's Markdown of a legal page, `undefined` if missing (ADR-0034) | `FileSystemLegalPageStore` (`LEGAL_DIR/<id>.md`) |
| `WeatherForecastSource` | `read(point, elevations)`: forecast of a place at each elevation | `OpenMeteoForecastSource` (with a `CallBudget`) |
| `SnowDepthSource` | `id`, `coverage`, `publishes` (hourly or daily); `readLatest(area)`: the latest value of each station of one network around the ski areas ([ADR-0043](adr/0043-weather-from-several-sources.md)) | `SlfSnowDepthSource`, `MeteoSwissSnowDepthSource`, `GeoSphereSnowDepthSource`, `AvalancheReportSnowDepthSource`, `MeteotrentinoSnowDepthSource`, `DwdSnowDepthSource`, `MeteoFranceSnowDepthSource`, `SnotelSnowDepthSource`, `SmhiSnowDepthSource`, `ChmiSnowDepthSource`, `MeteoHubSnowDepthSource`, `MetNorwaySnowDepthSource` (all through `JsonClient`, each keeps what it has loaded in an `ExpiringCache`) |
| `SnowDepthArchive` | `id` of the `SnowDepthSource`, or one of its own where there are no current values (eHYD, GHCN-Daily, ARPA Lombardia); `read(area, from)`: the values by day in parts; `readEdition()`: names the edition of the checked values, where the network tells; `hasOnlyEditions`: nothing is added in between; `isSparse`: read up to 80 km around the ski areas ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) | `GeoSphereSnowDepthArchive`, `SlfSnowDepthArchive`, `DwdSnowDepthArchive`, `MeteoFranceSnowDepthArchive`, `MeteoSwissSnowDepthArchive`, `EhydSnowDepthArchive`, `MeteotrentinoSnowDepthArchive`, `AvalancheReportSnowDepthArchive`, `SnotelSnowDepthArchive`, `GhcnDailySnowDepthArchive`, `SmhiSnowDepthArchive`, `ChmiSnowDepthArchive`, `LombardySnowDepthArchive`, `MetNorwaySnowDepthArchive` |
| `SnowDepthStore` | `save(network, measurements, collectedAt)`: keep one value per station and day; `add(network, measurements)`: the same for an archive; `archiveImport(network)`, `markImported(network, archiveImport)`, `markChecked(network, checkedAt)`: the last import of an archive and when its edition was compared; `findLatest(network, box, since)`; `collectedAt(network)` ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)) | `SqliteSnowDepthStore` (`node:sqlite`, on `SqliteDatabase`) |
| `SnowHistory` | `stations()`; `snowDaysByMonth(station, from, minDepthCm)`, `depthsByDay(station, from)`: the stored values over the years; `archiveVersion()`: changes with every import of an archive | `SqliteSnowHistory` (on `SqliteDatabase`) |
| `Logger` | `debug/info/warn/error(message, fields?)`; fields only in structured output | `ConsoleLogger` (plain text, fields hidden) |

## Frontend Use Cases

| Use case | Responsibility | Called by |
|----------|----------------|-----------|
| `SelectRegionUseCase` | Show a raw bbox (`?bbox=`): clear the shown ski area, load the terrain | `UrlRegionSelector` |
| `ShowSkiAreaListUseCase` | Show the list of ski areas (FR-SEARCH-015) with the filters of the URL: stop loads, remove the terrain, load the ski areas the first time | `UrlRegionSelector` (`?view=ski-areas`, menu, redirect of new visitors, FR-SEARCH-012) |
| `OpenSkiAreaUseCase` | Look up a ski area by ID, show it (label, ski-area card) and load its region; with incomplete statistics, compute the missing figures from the loaded lifts and runs (FR-SEARCH-013); resolves whether it was shown | `UrlRegionSelector` (deep link, back/forward, search selection, redirect of returning visitors, FR-SEARCH-012); remembers a shown ski area in `RecentSkiAreaStore` |
| `ShowLegalPagesUseCase` | Link the legal pages the operator has provided, none if the server cannot tell (FR-MENU-002) | `main.ts` at start |
| `ChangeSettingsUseCase` | Change settings (appearance, quality, animations, units, exaggeration, stats panel; FR-SET-001), keep them and apply them: build the region again or only the layers with texts | `DomSettingsDialog` |
| `RememberViewUseCase` | Save the camera view of the shown terrain when the camera comes to rest (FR-CAM-007) | `ThreeSceneRenderer` (`onViewChange`) |
| `ShowCompassUseCase` | Turn the compass with the camera, hide it without a terrain (FR-CAM-010) | `ThreeSceneRenderer` (`onViewRender`) |
| `PreviewBusStopUseCase` | Show the flag of a stop hovered in a bus line's stop list (FR-FEAT-020) | `DomFeatureDetailsView` (stop list) |
| `FollowProfileUseCase` | Move the flag of the selected run to the place read in its elevation profile (FR-FEAT-021) | `DomFeatureDetailsView` (elevation profile) |
| `SelectBusStopUseCase` | Select a stop clicked in a bus line's stop list, keeping the line, and show the line at it (FR-FEAT-020) | `DomFeatureDetailsView` (stop list) |
| `HighlightBusLineUseCase` | Highlight the way of the bus line chosen in a stop's details panel, alone, or remove it (FR-FEAT-020) | `DomFeatureDetailsView` (line link) |
| `SelectFeatureUseCase` | Show the details of the selected lift, run or point of interest, or hide them and clear the selection (FR-FEAT-008) | `ThreeSceneRenderer` (`onFeatureSelect`), `DomFeatureDetailsView` (close), `DomBottomSheet` (pulled down) |
| `SetRunCategoriesUseCase` | Show the runs of the chosen categories (FR-FEAT-013): keep them in the URL and rebuild the runs layer | `DomRunCategoryToggles` |
| `SetLabelCategoriesUseCase` | Show the flags and pins of the chosen categories (peaks, places, restaurants, ski services, medical, lift stations, public transport, parking; FR-FEAT-019, FR-FEAT-008): keep them in the URL and rebuild the labels, restaurants, ski-services, medical, transport and lift-targets layers | `DomLabelCategoryToggles` |
| `SetObjectCategoriesUseCase` | Show the objects of the chosen categories (forests, buildings, water, …; FR-FEAT-006): keep them in the URL and build or remove the layers of the changed ones | `DomObjectCategoryToggles` |
| `SetTextureModeUseCase` | Switch the surface texture mode (land cover, aerial, OpenTopoMap, slope angle, elevation, temperature) and keep it in the URL | `DomTextureModeSelector` |
| `SearchSkiAreasUseCase` | Search ski areas by name for autocomplete | `DomSkiAreaSearchBox` (selection → `UrlRegionSelector`) |
| `SearchMapUseCase` | Find lifts, runs, peaks and places of the shown region (FR-SEARCH-021) in the `MapSearchIndex` | `DomSkiAreaSearchBox` |
| `ShowFoundPlaceUseCase` | Fly to a result of that search and select it, also while its category is hidden (FR-SEARCH-023) | `DomSkiAreaSearchBox` |
| `ListRecentSkiAreasUseCase` | The recently shown ski areas, offered before anything is typed (FR-SEARCH-011) and in the menu (FR-MENU-004) | `DomSkiAreaSearchBox`, whose list `DomAppMenu` shows too |
| `GetWeatherForecastUseCase`, `GetSnowDepthUseCase` | Weather of a ski area (FR-WEATHER-001/002) | `DomWeatherPanel`, once visible |
| `GetSnowSeasonUseCase` | The snow depth through the season near a ski area (FR-SNOW-004) | `DomSnowReliabilityPanel`, once opened |

Shared services:

- `ViewerState` holds the currently shown terrain (bbox, `RegionData`, `TerrainModel`,
  attribution), the selected texture mode, the shown run, label and object categories and the settings.
- `SurfacePainter` applies the selected texture mode to the current terrain (loads remote
  textures, drops superseded results, falls back to elevation colours on errors); used by
  `RegionLoader` and `SetTextureModeUseCase`.
- `TemperatureLayer` loads the forecast of the shown ski area once the texture mode `temperature` is chosen and gives the
  temperatures of the chosen day to the renderer and the legend and names the source (FR-TEX-008); called by `SurfacePainter`, `RegionLoader` and when the units change.
- `FavouriteSkiAreas` holds the favourite ski areas (FR-FAV-001) and tells the card, the list and the menu when they change.
- `RegionData` holds the data of one region selection: each resource (land cover, ski
  features, buildings, cliffs, dams, trees, avalanche barriers, roads, landmarks, points of interest, bus routes) is loaded at most once, on first use;
  `buildingsIfLoaded()` gives the buildings, or none if they failed to load; `forestClearings()` derives what cuts
  aisles into forests (never fails); `skiFeaturesOnTerrain()` gives the ski
  features with missing run difficulties estimated (ADR-0032), once the `RegionLoader` has handed it the terrain
  (`setTerrain`, `failTerrain`). Created by the
  `RegionLoader`, used by the map layers and the `SurfacePainter`
  ([ADR-0021](adr/0021-region-data-and-geometry-worker.md)).
- `MapSearchIndex` holds what the search finds in the shown region (FR-SEARCH-021). It is built when the search field is first
  focused, from the `RegionData` of the shown terrain: `searchLayers` are the map layers with names, with every category
  switched on, built by the `LayerGeometryBuilder` but not shown. It grows layer by layer, leaves out a layer that fails, and is
  built anew for another terrain or other units.
- `RegionLoader` loads the terrain of a bbox, shows it (with the saved camera view of the same bbox if it is
  plausible, FR-CAM-007, else the initial view), paints the surface and builds the map layers, then bakes the
  terrain light (ADR-0040); its status has two steps until the terrain is visible, `terrain` (the elevation data)
  and `model` (building the 3D model, until the awaited `showTerrain` has shown it, ADR-0044);
  every selection takes a ticket (`begin()`, with an `AbortSignal` aborted by the next one),
  results and errors of superseded selections are dropped; used by
  `SelectRegionUseCase` and `OpenSkiAreaUseCase`. `reloadLayer(id)` builds one layer of the current
  selection again from its `RegionData`, `reloadLayers(isAffected)` all layers a change affects: those naming the changed setting in
  `MapLayer.dependsOn` (units, label or run categories) or belonging to the switched `objectCategory` (used by
  `ChangeSettingsUseCase`, `SetLabelCategoriesUseCase`, `SetRunCategoriesUseCase` and `SetObjectCategoriesUseCase`). `reload()` builds the whole
  region again with the current options (used by `ChangeSettingsUseCase`): a new `RegionData` shares the loaded map data
  (`forNewTerrain`), the selection's ticket stays valid and its `load` resolves after the new build.

## Frontend Driven Ports

| Port | Responsibility | Adapter(s) |
|------|----------------|------------|
| `SkiAreaCatalog` | Search ski areas / get one by ID / list all downhill ones (FR-SEARCH-015) | `HttpSkiAreaCatalog` |
| `SkiAreaView` | Show the selected ski area (or none) and computed figures (`showComputedStatistics`) | `DomSkiAreaView` (search field emptied, ski-area card `#ski-area-info` with excerpt hint and figures, tab title); on phones `DomBottomSheet` (`#sheet`) takes this card and the details panel (FR-SEARCH-014) |
| `TerrainRepository` | Fetch an elevation grid | `HttpTerrainRepository` (uses contracts codec) |
| `TextureRepository` | Fetch a texture image (+ sources, attributions) for a bbox + style | `HttpTextureRepository` |
| `SceneRenderer` | Display a `TerrainModel`, set the camera view, change the surface colouring (vertex colours, facet colours, an image, or land cover over the colours of the ground, ADR-0050), report the resting camera view and the view of every rendered frame, show a map layer's geometry including label flags (ADR-0026), report the lift, run or restaurant the user selects and clear that selection (FR-FEAT-008, ADR-0028), fly to a result of the search and select it (`showFoundPlace`, FR-SEARCH-023) (`showTerrain`, `clear`, `setView`, `setSurface`, `setTerrainLight`, `setMaxPixelRatio`, `onViewChange`, `onViewRender`, `showLayer`, `removeLayer`, `onFeatureSelect`, `moveSelectionFlag`, `clearFeatureSelection`, `highlightBusLine`, `previewBusStop`, `selectBusStop`); `showTerrain` may resolve later, once a renderer that is still loading shows the terrain | `ThreeSceneRenderer` (flags via `HtmlLabelView`), loaded in a chunk of its own through `LazySceneRenderer` (NFR-PERF-007, ADR-0044) |
| `FeatureDetailsView` | Show or hide the details of the selected lift, run or point of interest (FR-FEAT-008), or of a bus line (FR-FEAT-020) | `DomFeatureDetailsView` (`#feature-details`) |
| `StatusView` | Show what is loading (ski area, terrain = its elevation data, model = the 3D model until it is shown, texture, runs; several at once, each ended by `done`) or an error, which goes with the next load or when the list of ski areas opens; hidden when nothing loads | `DomStatusView` |
| `LegalPageRepository` | Which legal pages the operator has provided, with their links (ADR-0034) | `HttpLegalPageRepository` (`GET /api/v1/legal`) |
| `LegalPagesView` | Show the links of the provided legal pages | `DomAppMenu` (menu and About dialog) |
| `AttributionView` | Display data attributions | `DomAttributionView` |
| `ViewStore` | Keep the last camera view per bbox | `LocalStorageViewStore` (`localStorage` key `slopescape.view`, one entry) |
| `SettingsStore` | Keep the settings of this device (FR-SET-001) | `LocalStorageSettingsStore` (`localStorage` key `slopescape.settings`, only what differs from the defaults) |
| `MotionView` | Turn animations on or off (FR-SET-003) | `DomMotionView` (`data-motion` on the root element) |
| `TemperatureView` | Legend of the temperatures on the terrain with the choice of the day (FR-TEX-008) | `DomTemperatureView` |
| `CompassView` | Show the direction the camera looks in, or nothing (FR-CAM-010) | `DomCompassView` |
| `AppearanceView` | Switch between light and dark (FR-SET-006) | `DomAppearanceView` (`data-theme` on the root element) |
| `RecentSkiAreaStore` | Keep the recently shown ski areas, most recent first (FR-SEARCH-011); a ski area that is no longer in the catalog is forgotten; the first one is where the redirect of FR-SEARCH-012 leads | `LocalStorageRecentSkiAreaStore` (`localStorage` key `slopescape.recentSkiAreas`, up to 6 entries with name and location: 5 listed plus the shown one) |
| `FavouriteSkiAreaStore` | Keep the favourite ski areas and tell when another tab changes them (FR-FAV-001) | `LocalStorageFavouriteSkiAreaStore` (`localStorage` key `slopescape.favouriteSkiAreas`, ID, name and location of each) |
| `SkiAreaListView` | Show/hide the list of ski areas with its filters (FR-SEARCH-015) | `DomSkiAreaList` (`#ski-area-list`, an inbound adapter too: it filters and sorts by `domain/ski-areas/ski-area-list.ts`), with the details `DomSkiAreaDetails`, the map tab `DomSkiAreaMapPanel` and, loaded on demand, `DomSkiAreaMap` (Leaflet, [ADR-0039](adr/0039-ski-area-map-with-leaflet.md)) |
| `SkiAreaListStore` | Keep tab, filters and sorting of the list in the URL (FR-SEARCH-016) and, for the next time it is opened from the menu, on this device (FR-SEARCH-018) | `UrlSkiAreaListStore` (`?tab=`, `q`, `country`, `runLength`, `lifts`, `highest`, `vertical`, `snow`, `favourites`, `sort`; defaults left out, `replaceState`), `LocalStorageSkiAreaListStore` (`localStorage` key `slopescape.skiAreaList`, the same parameters as text) |
| `TextureModeStore` | Keep the chosen texture mode (FR-TEX-007) | `UrlTextureModeStore` (`?texture=<mode>`, default left out, `replaceState`) |
| `RunCategoryStore` | Keep the shown run categories (FR-FEAT-013); a `CategoryStore<RunCategory>` | `UrlRunCategoryStore` (`?runs=<category,…>`, default left out, `replaceState`) |
| `CategoryStore<LabelCategory>` | Keep the shown label categories (FR-FEAT-019) | `UrlLabelCategoryStore` (`?labels=<category,…>`) |
| `CategoryStore<ObjectCategory>` | Keep the shown object categories (FR-FEAT-006) | `UrlObjectCategoryStore` (`?objects=<category,…>`, default left out) |
| `LandmarkRepository` | Peaks and places of a region (FR-FEAT-015/016) | `HttpLandmarkRepository` (`peaks` and `places` layers) |
| `PoiRepository` | Points of interest of a region (FR-FEAT-017); the restaurants, ski services, medical places and transport (bus stops, stations, parking) are hovered (FR-FEAT-008) | `HttpPoiRepository` (`pois` layer) |
| `BusRouteRepository` | Bus routes of a region, cut to it; the lines at the bus stops (FR-FEAT-020) | `HttpBusRouteRepository` (`bus-routes` layer) |
| `WeatherRepository` | Forecast and snow depth of a ski area (FR-WEATHER-001/002) | `HttpWeatherRepository` |
| `SnowSeasonRepository` | Snow depth through the season near a ski area (FR-SNOW-004) | `HttpSnowSeasonRepository` |
| `SkiFeatureRepository`, `BuildingRepository`, `CliffRepository`, `DamRepository`, `TreeRepository`, `AvalancheBarrierRepository`, `RoadRepository`, `LandCoverRepository` | Fetch the ski features or one map layer of a region | `HttpSkiFeatureRepository`, `HttpBuildingRepository`, … (`adapters/out/http/`) |
| `RenderingStyleRepository` | Load `rendering-style.json` | `HttpRenderingStyleRepository` |
| `SurfaceBuilder` | Compute the ground of the terrain and draw the land cover over it, possibly in another thread, abortable (ADR-0045) | `WorkerLayerGeometryBuilder` (same workers and queue), `SameThreadLayerGeometryBuilder` |
| `LandCoverRasterizer` | Draw a `LandCoverDrawing` into an image (ADR-0012), used by the `SurfaceBuilder` adapters | `CanvasLandCoverRasterizer` (`OffscreenCanvas`) |
| `MapLayer` | One layer drawn on the terrain (`load(RegionData)` → `LayerBuild`); implemented in `application/layers/`, not by adapters | `LiftLayer`, `RunLayer`, `ForestLayer`, … |
| `TerrainMeshBuilder` | Simplify the terrain grid to the low-poly mesh (ADR-0023), possibly in another thread | `WorkerLayerGeometryBuilder`, `SameThreadLayerGeometryBuilder` |
| `LayerGeometryBuilder` | Turn a `LayerBuild` into `LayerGeometry` on a terrain model, abortable | `WorkerLayerGeometryBuilder` (pool of module Web Workers, `adapters/out/worker/`, ADR-0045), `SameThreadLayerGeometryBuilder` (fallback) |
| `TerrainLightBaker` | Bake the cast shadows and sky visibility of a terrain (ADR-0040), possibly in another thread, abortable | `WorkerLayerGeometryBuilder` (same workers and queue), `SameThreadLayerGeometryBuilder` |
| `RunDifficultyEstimator` | Estimate missing run difficulties on a terrain model (ADR-0032), abortable | `WorkerLayerGeometryBuilder` (same workers and queue), `SameThreadLayerGeometryBuilder` |

## Cross-Cutting

- **Configuration:** `apps/backend/src/config` parses `process.env` into a typed,
  validated config object (zod). Frontend uses Vite `import.meta.env` (`VITE_API_BASE_URL`).
  An optional, gitignored `apps/backend/.env` is loaded into `process.env` on start
  (`process.loadEnvFile`); real environment variables win. Template: `apps/backend/.env.example`.
  All variables: [10 – Configuration](10-configuration.md).
- **Errors:** domain errors are typed classes (`InvalidBoundingBoxError`,
  `RegionTooLargeError`, `ElevationDataUnavailableError`). The HTTP adapter maps
  them to RFC 9457 problem+json responses.
- **Logging:** port `Logger` (`log.info(message, fields?)`), one `ConsoleLogger` created in `main.ts` and injected as `log` into every component that logs; Fastify uses it through `FastifyLogger` ([ADR-0017](adr/0017-console-logging.md)). Outgoing adapters log every external request with URL (redacted) and status, plus retry delays, rate-limit pauses and endpoint switches. Domain does not log. The frontend has no `Logger` port: `logDuration` (`application/services/log-duration.ts`) writes the duration of each expensive frontend job with `console.log` – terrain model and mesh, land-cover drawing, ground and rasterising, slope colours and every layer build ("Trees layer built in 12ms", worker logs included), and `OpenSkiAreaUseCase` logs the start of each ski-area load
("Loading ski area Obertauern (osm-relation-3165847)") – to measure load times in the browser console (decided by the maintainer 2026-12-13).
- **Dev setup:** Vite dev server proxies `/api/` and `/legal/` to the backend.

## Technology

| Concern | Choice |
|---------|--------|
| Runtime | Node.js 26 |
| Language | TypeScript (strict), ESM only |
| Backend HTTP | Fastify |
| GeoTIFF reading | `geotiff` (geotiff.js), for the GLO-30 tiles |
| Parquet reading | `hyparquet`, for the snow depths of GHCN-Daily (ADR-0055) |
| Image decoding and encoding | `sharp`: map tiles, textures and the Mapterhorn elevation tiles |
| Validation | zod |
| Frontend build | Vite |
| 3D | Three.js (`OrbitControls`) |
| Region selection (M3) | Ski-area search, plain DOM autocomplete ([ADR-0007](adr/0007-ski-area-search-replaces-2d-map.md)); list and map of all ski areas |
| Map of ski areas (M10) | Leaflet, only in `DomSkiAreaMap` with its layers (`CanvasLayer`) and `SmoothZoom`, loaded on demand ([ADR-0039](adr/0039-ski-area-map-with-leaflet.md)) |
| User interface | Plain DOM and CSS, Material 3 look ([ADR-0037](adr/0037-material-3-design.md)) |
| Large JSON import | Line-by-line reading (`node:readline`, one feature per line), only inside `adapters/out/openskidata` |
| Unused code | Knip |
| Tests | Vitest |
| Lint/format | ESLint (typescript-eslint, incl. the rules with type information) + Prettier |
