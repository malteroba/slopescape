# Roadmap

## M0 – Project Setup `done`

- npm workspaces monorepo (`apps/backend`, `apps/frontend`, `packages/contracts`).
- `tsconfig.base.json` (strict, ESM, `moduleResolution: bundler`).
- ESLint (typescript-eslint, boundary rules + architecture test), Prettier, Vitest projects.
- Root scripts: `dev`, `build`, `test`, `lint`, `typecheck`, `format`.
- Walking skeleton: `GET /api/v1/terrain` (single Copernicus tile) → SKTR → Three.js mesh
  of a hard-coded region (Damüls).

**Done when:** `npm run lint && npm run typecheck && npm test` pass on an empty skeleton;
`npm run dev` starts backend + frontend with `/api` proxy.

## M1 – Hard-coded Region in 3D `done`

- contracts: terrain DTOs + binary codec (+ tests).
- Backend domain: `BoundingBox`, `RegionLimits`, `DemTileId`, `GridSpec`, `ElevationGrid`,
  `resampleGrid`, `mosaic`, `fillNoData`, `computeTargetGridSpec`.
- Backend application: `GetTerrainUseCase`, `GetRegionsUseCase`, `GetAttributionsUseCase` + ports.
- Backend adapters: `CopernicusCogTileSource`, `FileSystemBlobCache`, `StaticRegionCatalog`,
  Fastify routes `/regions`, `/terrain`, `/attributions` (`/regions` and `/attributions` removed on 2026-12-29, nothing used them), problem+json error handler.
- Frontend domain: `LocalProjection`, `TerrainModel` (+ `terrainHeightAt`, closed `TerrainBase`),
  `HypsometricPalette`, `initialViewFor`.
- Frontend adapters: `HardcodedRegionSelector`, `HttpTerrainRepository`, `ThreeSceneRenderer`
  (OrbitControls, collision), `ResetViewUseCase` + `DomViewControls`, `DomAttributionView`, loading/error indicator.

**Acceptance criteria**
1. Opening the app shows Damüls-Mellau as a 3D terrain within 10 s (cold cache).
2. Rotate, zoom, pan work with mouse and touch; camera cannot go below terrain.
3. "Reset view" restores the initial camera.
4. Copernicus attribution is visible.
5. A second backend start serves the terrain from disk cache without network access.
6. Requesting a bbox > 400 km² returns HTTP 422 problem+json.

**Verification (2026-12-10)**

| AC | Result |
|----|--------|
| 1 | Cold cache (empty `CACHE_DIR`): `/terrain` 512² in 1.8 s; warm 0.13 s. Rendering checked manually in the browser. |
| 2 | `OrbitControls` (mouse + touch), collision clamp via `terrainHeightAt` (unit-tested); touch not tested on a device. |
| 3 | `ResetViewUseCase` + `DomViewControls` (unit-tested), checked manually. |
| 4 | Attribution from the SKTR header shown by `DomAttributionView`; `/attributions` returns it too. |
| 5 | Restart with `COPERNICUS_BASE_URL=https://invalid.invalid`: cached region 200 (0.16 s), uncached region 502. |
| 6 | bbox 9.0,47.0,10.0,48.0 → 422 `application/problem+json` (`region-too-large`). |

## M2 – Map Texture & Keyboard Camera `done`

- `/texture` endpoint (`XyzMapTileSource` for `basemap-ortho`, `s2cloudless-2016`, `opensnowmap`),
  provider fallback by coverage, overlay compositing, caching, attribution. **Done (M2a).**
- Texture modes: Aerial, Aerial + pistes, Slope angle, Elevation (`SurfacePainter`,
  `SetTextureModeUseCase`, `DomTextureModeSelector`, `HttpTextureRepository`). **Done (M2b).**
- Keyboard fly controls: WASD/arrows, Q/E, Shift (`flyView`, `KeyboardFlyInput`). **Done (M2c).**
- Vertical exaggeration: constant `VERTICAL_EXAGGERATION` in `main.ts` instead of a UI slider
  (decided 2026-12-10; a slider can be added later without touching the domain).

**Verification (2026-12-10)** – M2 has no separate acceptance criteria; checked against its requirements.

| Requirement | Result |
|-------------|--------|
| FR-TEX-001/002 | Aerial texture draped over the terrain; dropdown switches to elevation colours and back (checked in the browser). |
| FR-TEX-003 | Terrain and texture attributions shown together (`SurfacePainter`, unit-tested, checked in the browser). |
| FR-TEX-004 | Damüls uses basemap.at; outside Austria Sentinel-2 cloudless 2016 (provider fallback unit-tested in the backend). |
| FR-TEX-005 | "Aerial + pistes" composites the OpenSnowMap overlay (checked in the browser). |
| FR-TEX-006 | Slope classes (`slope.ts`, unit-tested), configurable in `rendering-style.json` (`terrain.slopeColors`); visible striping on some slopes from DEM resampling, possible later smoothing. |
| FR-CAM-005 | WASD/arrows, Q/E, Shift (`flyView`, `KeyboardFlyInput`, unit-tested; checked in the browser). |

## M3 – Ski-Area Search `done`

See [ADR-0007](adr/0007-ski-area-search-replaces-2d-map.md) and [ADR-0008](adr/0008-openskidata-import.md).
Split into two steps (decided 2026-12-10).

### M3a – Catalog, search and result list `done`
- Backend: `SkiDataSource` port + `OpenSkiDataGeoJsonSource` (line-by-line, gzip raw cache),
  `ImportSkiDataUseCase` (Europe filter, extent/core/anchor, `deriveRegionBox`, stable IDs,
  import revision), `SkiAreaCatalog` port + `BlobCacheSkiAreaCatalog`, `SearchSkiAreasUseCase`
  (`normalizeSearchText`, `rankSkiAreas`), `PeriodicImportScheduler` +
  `npm run import:skidata -w apps/backend` CLI.
- Endpoint `GET /ski-areas?q=`; OpenSkiData attribution.
- Frontend: `DomSkiAreaSearchBox` top left (ARIA combobox with filtered dropdown, 150 ms debounce,
  stale requests aborted, ↑/↓/Enter/Escape, mouse). Selecting a result only logs it – no effect yet.

### M3b – Load the selected area `done`
- Backend: `GET /ski-areas/{id}` + `GetSkiAreaUseCase`.
- Frontend: the terrain loading of `SelectRegionUseCase` moved into the shared `RegionLoader`
  service (drops results of superseded selections); `OpenSkiAreaUseCase` (look up by ID, show the
  ski area, load its region) and `SelectRegionUseCase` (raw bbox) use it. No change to
  terrain/rendering code.
- `UrlRegionSelector` replaces `HardcodedRegionSelector`: `?skiArea=<id>` deep link, `?bbox=` for
  development, otherwise the default region (Damüls); a search selection pushes a history entry, so
  back/forward switch between ski areas.
- `DomSkiAreaView` shows the selected ski area in the search field and the excerpt hint below it (since M6 in the
  ski-area card, FR-SEARCH-013).
- Later (2026-12-13, FR-SEARCH-011): the focused search field lists the recently viewed ski areas
  (`RecentSkiAreaStore` in `localStorage`; up to 5, without the shown one) until a search text is long enough (replaces the single `slopescape.lastSkiArea` entry).
- Later (2026-12-13/14, FR-SEARCH-012): without a selection a start screen (logo, introduction, six popular ski areas as
  tiles, data sources) replaces the default region; no terrain is loaded. The recently viewed ski areas are in the
  search; the redirect to the last ski area (FR-SEARCH-009) is withdrawn.
- Later (2026-12-27, FR-SEARCH-012): redirects replace the start screen, to the ski area viewed last or, for new visitors, to the
  map of ski areas.

**Acceptance criteria**
1. Typing "damul" suggests "Skigebiet Damüls-Mellau-Faschina (Vorarlberg, Austria)" within 100 ms.
2. Selecting it renders the terrain; the URL contains `?skiArea=osm-relation-6940815`.
3. Reloading that URL opens the same ski area.
4. Selecting "Dolomiti Superski" shows an excerpt of at most 400 km² and the excerpt hint.
5. A failed import (e.g. invalid upstream JSON) keeps the previous catalog and logs an error.
6. Tests run against small recorded OpenSkiData fixtures, no network.

Verified 2026-12-11: 1, 5, 6 by automated tests; 2, 3, 4 and back/forward in the browser
(Playwright). An unknown `?skiArea=` shows "Ski area "…" not found.".

## D1 – Docker Image `done`

- Multi-stage `Dockerfile`, one image for API + frontend (ADR-0009, [09-deployment.md](09-deployment.md)).
- Backend: `STATIC_DIR` → `@fastify/static` (hashed assets `immutable`, rest `no-cache`),
  graceful shutdown on `SIGTERM`.

- GitHub Actions: CI (format, lint, typecheck, tests, build) and image build → GHCR.
- Docker Compose example (`examples/compose.yaml`) for an own server behind an existing reverse proxy.

Verified 2026-12-11: image builds (≈ 300 MB, no dev dependencies), terrain, texture (sharp on
Linux), catalog import into the volume, `?skiArea=` deep link in the browser, healthcheck
`healthy`, `docker stop` < 1 s, catalog reloaded from the volume after restart.

## M4 – Lifts, Pistes, Buildings `done`

- Lifts & runs from the OpenSkiData import (per-ski-area feature files),
  `GET /api/v1/ski-areas/{id}/features`; OSM + OpenSkiData attribution.
- Pistes as vector geometry with real (areas) or estimated width, coloured by difficulty, in
  every texture mode (ADR-0010); style configurable via `rendering-style.json`.
- 3D lifts: surface lifts draped on the terrain; aerial lifts with two parallel cables and solid
  pylons (mast + crossbar) at the inner nodes, pylon heights derived from a minimum cable
  clearance (OSM has no pylon heights; [ADR-0014](adr/0014-lift-pylons-from-cable-clearance.md)).
- Generic map layers (ADR-0011), `GET /api/v1/layers/{layer}` via Overpass
  (`OverpassElementSource`, retry/backoff); buildings (huts, lift stations, …) as blocks
  coloured by category (FR-FEAT-004); lift stations reach at least up to the cables.
- Moved to M6: labels, station/hut markers, feature info, layer toggles.

## M5 – Low-Poly Land Cover & Trees `done`

The more 3D detail, the better a stylised low-poly look fits instead of satellite or map
textures. Land cover from OSM replaces the textures as the default look:

- ✅ Land cover areas: water (`natural=water`, lakes and reservoirs), forest, scrub, meadow,
  bare rock, scree, glacier; streams as lines. New default texture mode `landcover`
  (FR-FEAT-009, [ADR-0012](adr/0012-client-side-land-cover-texture.md)).
- ✅ Forests as a 3D layer: closed canopy mesh over the forest areas, aisles for lifts/runs and
  clearings around buildings
  (FR-FEAT-005, [ADR-0013](adr/0013-forest-canopy.md)); low-poly mesh since 2026-12-24 ([ADR-0041](adr/0041-low-poly-forest.md)).
- ✅ OSM single trees and tree rows as low-poly 3D trees (layer `trees`, FR-FEAT-010).
- ✅ OSM avalanche barriers as thin walls on the terrain (layer `avalanche-barriers`, FR-FEAT-011).
- ✅ Rocks: boulders in bare-rock/scree areas and rock faces along OSM cliffs (layers `rocks`,
  backend `cliffs`, FR-FEAT-012).
- ✅ Camera limited so the terrain always stays in view; "reset view" button removed (FR-CAM-008).
- ✅ Forest aisles of lifts, runs and buildings are also painted into the land cover texture
  (snow colour), so pistes crossing forests no longer lie on the forest colour.
- ✅ Canopy patches below `forest.minPatchAreaM2` are left out (no single green pillars).
- ✅ Unmapped ground from the DEM: snow tinted by elevation, rock on steep slopes and sharp crests
  (FR-FEAT-009, `landCover.valley` / `rockAboveDegrees` / `ridgeRockDegrees`); added 2026-12-13, checked in
  the browser by the maintainer. Since 2026-12-24 from the shape of the relief, without `ridgeRockDegrees` (ADR-0042).

Verified 2026-12-12: automated tests; forest aisles in the texture checked in the browser by the
maintainer.

## M6 – Interactivity `done`

Completed 2026-12-20; what was left open is under "Later Ideas" → Feature info.

- Labels for lifts (name, type) and huts/buildings (name). Done as hover flags and details panels (below).
- 3D markers with labels: lift stations, huts, peaks (`natural=peak`, `ele`), services (ski
  rental, ski school, parking, first aid). Done: peaks and places (flags), lift stations, restaurants and huts,
  ski services, bus stops, train stations and parking, medical places (pins).
- Data prepared (2026-12-13, backend only, FR-FEAT-015 to 018): map layers `peaks`, `places`, `pois`
  (gastronomy, ski services, transport, safety) and `paths` (minor roads, tracks, paths), so a single
  extract import fills their tile cache.
- Done (2026-12-13): runs carry OpenSkiData's `tunnel` flag (e.g. ski tunnels in Damüls); the frontend
  draws them as dashed lines on the surface instead of bands, and they cut no forest aisle.
- Done (2026-12-18): lifts carry the `tunnel` flag too (import revision 7); surface lifts through tunnels are dashed
  and cut no forest aisle. Funiculars and railways have a train as pin icon.
- Done (2026-12-13): flags naming peaks and main places (FR-FEAT-019, ADR-0026): HTML pole + blurred panel,
  smaller with the distance, no occlusion or declutter (both flickered); thinned by data (places from village up,
  peaks in the top 30 % of the elevation range and dominant within 1.5 km); peaks and places switchable in the layer
  panel (`?labels=`). Further labels (huts, services, lifts) shall show in context. Checked in the browser by the
  maintainer (Obertauern, Ski Arlberg).
- Click/hover on lifts and huts shows feature info (lift capacity, duration, heating; hut
  opening hours, website).
  - Done (2026-12-14), step 1 for lifts and runs (FR-FEAT-008, ADR-0028): OpenSkiData lift and run details
    imported (import revision 5) and served; hover highlights the target (run groups, lift cables, pylons and
    stations) with a flag following the pointer; click/tap opens a details panel below the search (phones: centred
    card) with facts;
    icons by Font Awesome Free for the facts and all other icons of the app (ADR-0029); run length and gradient along the longest descent. Tuned in the browser with the
    maintainer (Obertauern).
  - Done (2026-12-16), lift station pins and flags take the station's OSM name where it says more than the lift's
    name (e.g. `Talstation Uga-Express`), else `<lift> – Bottom station` / `– Top station`.
  - Done (2026-12-14), ski-area card (FR-SEARCH-013): name, excerpt hint, run lengths by difficulty, total and
    elevations from OpenSkiData's statistics (import revision 6), missing figures computed from the loaded lifts
    and runs.
  - Done (2026-12-18), ski-area card: number of lifts and website (import revision 8).
  - Done (2026-12-14), bottom sheet on phones (FR-SEARCH-014, ADR-0030): one sheet for the ski-area card and the details
    panel, peek and open, dragged and flicked by touch; desktop keeps the floating cards (side sheet only with
    longer content).
  - Done (2026-12-15), step 2 restaurants (FR-FEAT-008): huts, restaurants, cafés and bars from the `pois` layer
    (now with `cuisines`), hovered in a circle of 15 m around the location and on their house; flag with name and
    category (mountain hut, cuisine, else kind, else `Restaurant`); details panel with category and elevation;
    icon pins (by kind, visible up to 3 km, switchable under Labels) so restaurants are found without hovering.
  - Done (2026-12-16), restaurant details: opening hours, website (link, new tab), phone (`tel:` link), terrace,
    vegetarian and vegan dishes and wheelchair access from OSM in the restaurant's panel.
  - Done (2026-12-15), step 3 transport (FR-FEAT-008): bus stops, train stations and parking lots from the `pois`
    layer (now with parking type, capacity and fee), like the restaurants: hovered on a circle of 15 m and their
    building, flag with name and kind (parking: spaces), details with spaces, fee and elevation; icon pins (bus, train,
    P) switchable as `Public transport` and `Parking` (off by default); bus stops of one name within 80 m merged; fuel stations,
    parking along the road, non-public parking (`access`, except customers of lifts and railways), guest parking (name or operator naming a hotel, apartment, …, or lying in a
    building other than its own or a lift station), parking reached by tracks only (> 60 m from a road) and parking > 1 km from every lift left
    out (Damüls-Mellau: 63 → 53 parking pins).
  - Done (2026-12-16), step 4 bus lines (FR-FEAT-020, ADR-0031): new `bus-routes` layer from OSM route relations
    (`route=bus`, Overpass and extract import), cut to each tile; a bus stop's panel lists its lines with their
    destinations as links; choosing one opens the line's panel (directions, stops in the region in order, the stop
    marked; back arrow) and shows that line's way and stop pins alone, all other pins muted; hovering a stop of the list shows its flag,
    clicking it selects it. No timetables.
  - Done (2026-12-17), step 5 ski services (FR-FEAT-008): ski shops, rentals and schools from the `pois` layer, like the
    restaurants (circle and house, flag with name and kind, purple pins by kind, label category `Ski services`, off by
    default); the panel shows all OSM details for now (contact, address, rental, repair, sports, brand, operator,
    wheelchair); kept as they are (2026-12-20). Pins in their own layer `SkiServiceLayer`, colour
    `skiServices.color` in `rendering-style.json`. Backend: no new import needed (the OSM tile cache keeps all tags).
  - Done (2026-12-20), step 6 medical places (FR-FEAT-008): doctors, pharmacies, defibrillators, first-aid and
    mountain-rescue posts from the `pois` layer, like the ski services (red pins, label category `Medical`, off by
    default). No new import needed; cached features are rebuilt with the new details, as every map
    layer has a `version` in its cache folder, `layers/<id>-v<version>/` (NFR-CACHE-002).
  - Done (2026-12-20), visibility distance per label category (`labels.categoryMaxDistances` in `rendering-style.json`,
    replaces `pinMaxDistance`): peaks, places and medical 25 km, lift stations 10 km, all others 3 km.
  - Done (2026-12-24), the previous ski area's 3D model goes at once when another one is opened (FR-SEARCH-019),
    instead of staying under the new ski area's card until the new terrain is there.
  - Done (2026-12-24), the 3D renderer is a chunk of its own (NFR-PERF-007, ADR-0044), so the start screen and the
    search no longer wait for Three.js; the status line shows building the 3D model as a step of its own.
- Layer toggles: each map layer individually switchable.
  - Done (2026-12-13 to 2026-12-17): label categories (FR-FEAT-019, FR-FEAT-008) as checkboxes under "Labels", kept in
    `?labels=`: peaks, places, restaurants, lift stations (on by default), ski services, medical, public transport, parking
    (off by default).
  - Done (2026-12-13): run categories (FR-FEAT-013) as checkboxes in the layer panel, kept in `?runs=`,
    freeride (difficulty `freeride`/`extreme`) as its own category, off by default.
  - Done (2026-12-19): objects (FR-FEAT-006) as switches under "Objects", kept in `?objects=`: forests, buildings, water,
    roads, rocks, avalanche barriers (all on by default). Checked by the maintainer.
- Details panels of lifts and runs:
  - Done (2026-12-19): elevation profile of a run in the details panel (FR-FEAT-021).
  - Done (2026-12-20): key figures in the panel's header, yes/no properties as tags below them; on phones a lift or run
    shows in the peek of the sheet first (FR-SEARCH-014).
  - Done (2026-12-20): the run's flag and the marked place of the elevation profile move together (FR-FEAT-021); on phones
    the view centres the selected flag (FR-CAM-009).
  - Fixed (2026-12-20): the longest descent of a run lost pieces where two of them meet at the same point, so length,
    vertical and gradient were too small for some runs (Obertauern 3a: 1.2 instead of 1.9 km).
  - Done (2026-12-26): a forked run is selected by the longest way through the place pointed at (`longestDescents`), so every part
    of it has its elevation profile; before, about 9 % of the length of the runs was in none (measured in seven ski areas).
  - Done (2026-12-26): runs are less split up (`runPieces`): sections with several numbers belong to each of their runs, unnamed
    variants to the run they leave and come back to; in the same seven areas 1118 instead of 1381 runs. Checked by the maintainer.
- Done (2026-12-19), phones: the layer panel is a bottom sheet of its own (ADR-0030, addendum).
- Done (2026-12-29), phones: the bottom sheet of the cards has a third state, full, up to the search field (FR-SEARCH-014,
  ADR-0030, addendum).
- Done (2026-12-29), ski-area card: header with icons, elevation range and a pale mountain ridge, the same in the 3D view and
  on the map of ski areas, where a row of its own opens the 3D view (FR-SEARCH-013, FR-SEARCH-017).
- Done (2026-12-16), estimated difficulty for downhill runs without one (Q11, ADR-0032): from areas and centre lines,
  the run's other pieces, adjoining runs, else the gradient; coloured as usual, marked "(estimated)" in the details panel,
  counted on the ski-area card.
- Done (2026-12-13), load time: lifts and runs are separate layers (`LiftLayer` first, `RunLayer` last), so
  lifts show right after the terrain and the other layers no longer wait for the runs; the status shows
  "Loading runs…" while they build. Durations of frontend jobs are logged to the console (`logDuration`),
  at the end the total from the elevation data to the finished map (`Region built in …`).
  Damüls-Mellau in the desktop browser: terrain model 333 ms, mesh 375 ms, land-cover texture ≈ 0.86 s
  (rasterising 655 ms, main thread), lifts 34 ms, forest 304 ms, rocks 426 ms, runs 919 ms. Rasterising: see M8 (ADR-0024, ground no longer in the texture).

## M7 – Finer Elevation Data `done`

Done before M6. Regions fully inside a finer open terrain model get it instead of GLO-30, without mixing
sources ([ADR-0022](adr/0022-finer-regional-elevation-sources.md)):

- Port `ElevationSource`, priority order `ELEVATION_SOURCES`, first complete source wins
  (FR-TERRAIN-008/009); `CopernicusElevationSource` wraps the existing GLO-30 logic.
- `LAEA_EUROPE` projection (EPSG:3035) and `resampleProjected` in the backend domain.
- `CogRangeSource` (range requests, block cache in `BlobCache`) and `BevAlsDtmElevationSource` (Austria, 1 m).
- Terrain header names the source, datum and attribution; attribution shown in the UI (FR-ATTR-001).
- Frontend grid size 1024 on desktop, 512 on phones.
- ✅ Sharper ridges in the rendering: cell diagonals follow ridges and gullies, crease shading
  (`terrain.creaseAngleDegrees`); checked in the browser by the maintainer (2026-12-13).
- ✅ Measured (2026-12-13, separate backend with an empty cache, `maxSize` default, desktop):

  | Ski area | Source | Cold | Warm |
  |---|---|---|---|
  | Obertauern | `bev-als-dtm` | 4.8 s | 0.9 s |
  | Ski Arlberg (`osm-way-539407909`) | `copernicus-glo30` | 7.9 s | 1.3 s |
  | Silvretta Arena Ischgl/Samnaun (crosses into Switzerland) | `copernicus-glo30` | 9.4 s | 1.6 s |

  Ski Arlberg falls back to GLO-30 because its bounding box reaches into Germany south of Oberstdorf (Biberkopf);
  a box inside it (St. Anton) loads from BEV. Cold times include the BEV read before the fallback. Warm requests
  hit the block cache; the remaining time is reprojection and resampling.
Since 2026-12-15 finished grids are cached too (`terrain/`, `TERRAIN_CACHE_DAYS`): a repeated request skips
reading, reprojection and resampling (GLO-30, tiles cached, 1024: Damüls-Mellau 0.32 s → 7 ms, Ski Arlberg
0.53 s → 12 ms).

Replaced on 2026-12-24: Mapterhorn is the first source worldwide, the adapter for the BEV model is gone
([ADR-0046](adr/0046-mapterhorn-elevation.md)).

- Measured 2026-12-24 what larger grids cost (Node, 4-core server, empty cache; Damüls 10 × 12 km / Arlberg 17 × 21 km).
  The grid stays at 1024 (512 on phones):

  | Grid | Spacing | Mapterhorn tiles | Grid read | Download (gzip) | Model and mesh in the browser | Triangles |
  |---|---|---|---|---|---|---|
  | 512 | 24 / 42 m | 1.3 / 3.1 MB | 0.4 / 0.3 s | 0.7 / 0.7 MB | 0.7 / 1.1 s | 91 k / 194 k |
  | 1024 | 12 / 21 m | 2.4 / 3.1 MB | 0.3 / 0.3 s | 2.9 / 2.8 MB | 1.7 / 2.4 s | 157 k / 330 k |
  | 2048 | 6 / 10 m | 8.6 / 7.6 MB | 3.6 / 0.8 s | 11.6 / 11.2 MB | 4.1 / 6.5 s | 234 k / 553 k |
  | 4096 | 3 / 5 m | 29 / 23 MB | 11 / 3.8 s | 46 / 45 MB | 8.1 s / – | 307 k / – |

  The mesh may deviate from the grid by 4 m (`terrain.maxErrorM`; since 2026-12-26 by 8 m on gentle and 2.5 m on steep ground,
  [ADR-0052](adr/0052-calm-gentle-ground.md)), which limits the accuracy more than the grid does.
  Since 2026-12-25 heights are sent in steps of 10 cm ([ADR-0047](adr/0047-terrain-heights-in-steps.md)), which makes the
  downloads about a quarter as large: 0.7 MB for both regions at 1024.

Acceptance: Obertauern loads from BEV (header `source = bev-als-dtm`) with visibly sharper ridges and peaks; a
region crossing the Austrian border loads entirely from GLO-30; adapter tests run against a small synthetic
EPSG:3035 GeoTIFF without network; cold and warm `/terrain` times measured for Obertauern and Ski Arlberg.

## M8 – Low-Poly Terrain `done`

The terrain gets the low-poly look of the other layers ([ADR-0023](adr/0023-low-poly-terrain-mesh.md),
FR-TERRAIN-010):

- `buildTerrainMesh`: Delaunay greedy insertion with a maximum vertical error (`terrain.maxErrorM`), grid edges
  kept, own implementation in the frontend domain.
- `TerrainModel` with the grid for analyses and the simplified `mesh` for rendering; `terrainHeightAt` via a
  triangle bucket index; piste surfaces cut along mesh triangles; base walls from the mesh's edge vertices.
- Built in the geometry worker before the layers; flat-shaded; `maxErrorM = 0` keeps the full grid.

Done (2026-12-13): mesh, triangle index, base walls, piste cutting, worker job and style key; Obertauern
1024 × 685: 75 k triangles at 4 m (0.5 s to build, Node), height lookup about 1.5× the grid's. Default `maxErrorM`
chosen in the browser by the maintainer (2026-12-13). Ground per facet (`groundFacets`): the unmapped ground is
drawn triangle by triangle into the land-cover texture (replaced by facet colours in the mesh, ADR-0024), so
snow/rock edges follow the facets; rock thresholds
by elevation (`landCover.rockThresholds`); checked in the browser by the maintainer (2026-12-13).
Damüls-Mellau in the desktop browser: mesh 0.36–0.38 s for 76 k triangles; with the mesh forest and rocks take
≈ 30–40 % longer than on the full grid (height lookup).
Ski Arlberg (GLO-30, see M7) checked in the browser by the maintainer (2026-12-13): mesh 549 ms for 197 k
triangles, land-cover texture rasterised in 909 ms (main thread), forest 652 ms, rocks 958 ms, runs 2378 ms;
slow but acceptable for now. On an Android phone (Chromium, grid 512): mesh 324 ms for 159 k triangles, land-cover
texture rasterised in 1765 ms (main thread), forest 762 ms, rocks 1329 ms, runs 2128 ms. The phone grid has
≈ 60 % fewer samples than the desktop grid (GLO-30 native, about 790 × 690), but the mesh only ≈ 20 % fewer triangles:
the error limit keeps the relief, not the grid.
Afterwards (2026-12-13, [ADR-0024](adr/0024-ground-as-facet-colours.md)): the ground is coloured per facet in the
mesh and the land cover is a transparent texture over it; Ski Arlberg rasterises the texture in 309 ms instead of
909 ms (desktop); mapped rock is drawn darker than the ground's rock (`landCover.groundRock`). Checked in the
browser by the maintainer.
Afterwards (2026-12-13, [ADR-0025](adr/0025-water-as-draped-surfaces.md)): water left the texture; lakes and
rivers (`WaterLayer`, early) and streams (`StreamLayer`, late) are draped surfaces like the runs, sharp at any zoom;
waterway lines are simplified to half their width (Obertauern: water 87 ms, streams 153 ms instead of 383 ms
together). The rendering style has one section per map layer (`water`, `streams`, `runs` instead of `pistes`);
lakes are an icy blue. Checked in the browser by the maintainer (glacier ski areas included).
Streams then became thin, semi-transparent lines of constant screen width, hidden when zoomed out beyond
`streams.maxViewDistance` (153 ms as bands → a few milliseconds).
Main roads (FR-FEAT-014, 2026-12-13): `motorway` … `tertiary` without tunnels and galleries as draped bands of a
width per class (`RoadLayer`, after the water; backend layer `roads`). Load time: terrain model 340 → 110 ms
(written straight into the arrays) and land-cover ground 89 → 31 ms (crests only at the mesh samples), Obertauern
in the desktop browser.
Minor roads (2026-12-13): `residential`, `unclassified`, `service` from the `paths` layer join the main roads in
`RoadLayer` as narrower bands (5 / 5 / 3.5 m); tracks and paths are not shown yet. Roads layer in Damüls-Mellau
72–100 ms (before: 16 ms), less elsewhere; accepted by the maintainer for the visual gain.
Tunnels and galleries (FR-FEAT-022, 2026-12-24): round portals and dashed lines for road tunnels, plain blocks for
galleries, portals for run tunnels.
Bridges (FR-FEAT-024, 2026-12-26): road bridges as a slab with parapets and piers; at first only those at least
3 m above the terrain, since the same day all of them (`roads.minBridgeHeight` 0).

Acceptance: Obertauern and Ski Arlberg render low-poly with pistes, forests, rocks and lifts lying on the facets;
triangle counts and mesh build times measured (desktop and phone); default `maxErrorM` chosen in the browser.

## M9 – App Menu, Settings & Material 3 `done`

Everything around the map, starting with the pages a public instance needs. Implemented 2026-12-19 to 2026-12-23.

- **App menu** (FR-MENU-001 to 004): a menu button in the left end of the search field opens a menu sliding in from the left,
  with the recently viewed ski areas, the About dialog (introduction and data sources), the legal pages and the source code.
- **Legal notice and privacy policy** from the operator's Markdown files in `LEGAL_DIR`, served by the backend at
  `/legal/<id>`, or hosted elsewhere (`LEGAL_NOTICE_URL`, `PRIVACY_URL`); linked only if present
  ([ADR-0034](adr/0034-operator-legal-pages.md)). Templates in `examples/legal/`.
- **Settings** (FR-SET-001 to 007): appearance, units, terrain height, graphics quality, animations and performance stats.
- **Light and dark mode** (FR-SET-006) and the **Material 3** look for the whole app
  ([ADR-0037](adr/0037-material-3-design.md)).

**Acceptance criteria**
1. Desktop and phone: the menu button opens the menu; ×, Escape and a click beside it close it; keyboard focus moves into the menu and back to the button.
2. `About & data sources` shows the About dialog with the data sources; the legal notice, the privacy policy and
   GitHub open in a new tab. Without `legal-notice.md` / `privacy.md` in `LEGAL_DIR` their links are missing.
3. The menu is reachable on the list of ski areas and with a ski area shown.
4. Every choice in the settings applies at once to the shown ski area, keeps the camera view and survives a reload.
5. Light and dark: menu, cards, layer panel, dialogs, list of ski areas and map labels are readable in both, on desktop and
   phone.

Settings, light and dark mode checked by the maintainer (2026-12-20).

## M10 – List & Map of Ski Areas `done`

A page of its own to find ski areas without knowing their names. Implemented 2026-12-22 to 2026-12-26.

- **List** of all downhill ski areas with filters and sorting, kept in the URL and remembered on the device
  (FR-SEARCH-015, 016, 018, [ADR-0038](adr/0038-ski-area-list-filtered-in-the-browser.md)).
- **Map** of the filtered ski areas as a second tab, with country borders and the details of the chosen ski area
  (FR-SEARCH-017, [ADR-0039](adr/0039-ski-area-map-with-leaflet.md)).
- Added 2026-12-28: the details beside the list too, the filters as a side sheet, or as a column from 1600 px on
  (FR-SEARCH-015, 017).
- Added 2026-12-29: a country field with suggestions; the ready-made filters and the one for the character of the slopes are gone
  (FR-SEARCH-015).

Checked in the browser on desktop, tablet and phone sizes, light and dark, the map also by the maintainer in Firefox on
Android.

## M11 – Weather & Snow Depth `done`

Forecast of seven days and measured snow depth from national networks on the ski-area card (FR-WEATHER-001 to 003,
[ADR-0043](adr/0043-weather-from-several-sources.md)). Implemented 2026-12-24; checked in the browser (Chromium) on desktop
and phone sizes.

Air temperature by height as a texture (FR-TEX-008), added 2026-12-30.

## M12 – Richer 3D Landscape `done`

More depth and detail in the 3D model, and faster loading. Implemented 2026-12-24 to 2026-12-27.

- **Light and distance**: baked terrain light, cast shadows and ambient occlusion (FR-TERRAIN-011,
  [ADR-0040](adr/0040-baked-terrain-light.md)); bluish haze that sets distant mountains apart (FR-TERRAIN-013); dusk sky in
  dark mode (FR-SET-006).
- **Ground**: rock faces, layers and snow in gullies from the shape of the relief (FR-FEAT-009,
  [ADR-0042](adr/0042-ground-from-relief.md)); calmer snow with larger facets (FR-TERRAIN-010,
  [ADR-0052](adr/0052-calm-gentle-ground.md)); sculpted cliff faces (FR-FEAT-012,
  [ADR-0051](adr/0051-sculpted-cliff-faces.md)); sharp edges of the land cover at any zoom (FR-FEAT-009,
  [ADR-0050](adr/0050-land-cover-with-sharp-edges.md)).
- **Water**: shallow channels for rivers and lakes (FR-TERRAIN-012, [ADR-0049](adr/0049-water-channels-in-the-terrain.md));
  dam walls as bodies (FR-FEAT-025, [ADR-0053](adr/0053-dam-walls-as-bodies.md)).
- **Forest**: aisles for roads, rivers and lakes, none on steep faces (FR-FEAT-005); snow on canopy, roofs and boulders
  (`snowCover` in `rendering-style.json`).
- **Lifts**: chairs, gondolas and cable cars on the cables (FR-FEAT-023, [ADR-0048](adr/0048-moving-lift-vehicles.md)); their
  movement is switched off for now (`lifts.vehiclesMove`).
- **Loading**: map layers built in parallel in several workers, the runs first (NFR-PERF-005,
  [ADR-0045](adr/0045-geometry-worker-pool.md)).

Checked in the browser (Chromium), mainly on Damüls-Mellau, Ski Arlberg and Obertauern.

## M13 – Favourites & Finding One's Way `done`

Getting to a ski area again quickly, and to a place within it. Implemented 2026-12-26 to 2026-12-27.

- **Search within the ski area**: lifts, runs, peaks and places above the ski areas (FR-SEARCH-021 to 023).
- **Favourites**: a star on card, list and map, names on the map before others, a filter, and entries in search and menu (FR-FAV-001 to 007).
- **Compass** along the top edge of the 3D view (FR-CAM-010).
- **Start without a start screen**: redirects lead straight to a ski area or the list (FR-SEARCH-012).
- **Ski-area card** with the same sections beside the 3D model and on the map of ski areas (FR-SEARCH-013), as a side sheet on
  tablets and in medium windows (FR-SEARCH-020).

Checked in the browser (Chromium) in desktop and phone sizes.

## M14 – Snow Reliability & Snow Statistics `in-progress`

For the next version (maintainer, 2026-12-27).

- **Snow reliability** of a ski area as one to five snowflakes, with its reason and the values by month (FR-SNOW-001 to 005).
  The calculation is decided ([ADR-0054](adr/0054-snow-reliability-at-the-height-of-the-runs.md),
  [ADR-0056](adr/0056-snow-reliability-by-kriging.md)).
- **Snow through the season**: this winter compared with the usual snow depth, opened from the rating. Needs values by day.
- **Steps**, about a pull request each (2026-12-28):
  1. SQLite database that keeps the snow depths read anyway ([ADR-0055](adr/0055-snow-depths-in-sqlite.md)): done.
  2. Read every station around a ski area regularly, whether somebody looks or not (ADR-0055): done.
  3. Show the snow depth from the database only, and read the networks several times a day (ADR-0055): done.
  4. Import of the archives by the server in the background, one network after the other, read again after each winter and
     with a new edition (ADR-0055): done.
     GeoSphere Austria: done (201 stations around ski areas, 104 of them with ten complete winters).
     SLF (Switzerland): done (260 stations, 204 of them with ten complete winters).
     DWD (Germany): done (1,116 stations, 648 of them with ten complete winters).
     Météo-France: done (985 stations in the mountain departments, 231 of them with at least six complete winters, 58 with ten).
     MeteoSwiss: done (310 stations, 186 of them with ten complete winters).
     Austrian hydrographic service (eHYD): done (646 stations in all of Austria, 602 of them with the seven winters up to 2022/23).
     Meteotrentino: done (41 stations, nine of them with at least six complete winters, as many observers do not measure every day).
     Avalanche warning services: done (198 stations; 59 of 66 of the LWD Tirol and 20 of 25 in South Tyrol have at least six complete
     winters. The other networks, among them Salzburg with Obertauern, publish the last twelve months only).
     SNOTEL (western USA and Alaska): done (812 of its 924 stations are up to 80 km from a ski area, 773 of them with at least six
     complete winters, 669 with ten).
     GHCN-Daily (NOAA, USA): done (2,124 stations up to 80 km from a ski area, only those with at least six complete winters).
     SMHI (Sweden): done (639 stations up to 80 km from a ski area, 311 of them with at least six complete winters).
     ČHMÚ (Czechia): done (686 stations, 611 of them with at least six complete winters). 235 of the 236 Czech ski areas have a
     rating instead of 50, and 40 in Poland and 12 in Slovakia near the border instead of none.
     ARPA Lombardia: done (53 stations, 28 of them with at least six complete winters).
     MET Norway: done (603 stations up to 80 km from a ski area, 330 of them with at least six complete winters), needs a client ID of
     the operator. 110 of the 138 Norwegian ski areas have a rating instead of none, and 15 more in Sweden near the border.
  5. Height of the runs, rating, values by month and season, with an endpoint (ADR-0054, FR-SNOW-004): done. With the
     archives of GeoSphere Austria, the SLF and the DWD about 850 ski areas have a rating.
     Estimate by kriging (ADR-0056): done, 2,346 of 4,133 ski areas have a rating with all networks so far.
  6. Frontend: the prototype with real values: rating and season on the ski-area card, column, sorting and filter in the list: done.
     Marked as beta until more ski areas have measurements (FR-SNOW-005, maintainer, 2026-12-29).
  - The list of ski areas (`GET /api/v1/ski-areas/list`) comes with the current snow depth: done. A column, sorting and a filter
    follow once enough ski areas have reliable values (maintainer, 2026-12-28).
  - Further measuring networks at any time, first the current values of the precipitation stations of MeteoSwiss (their past
    winters are imported already).
    MeteoHub (Italian regions): current values done (161 stations; 190 instead of 96 of the 240 Italian ski areas have a snow
    depth, 116 instead of 68 of the 127 with more than 10 km of runs). Its past winters need an account and are not read, so there is no rating from them.
- **Data sources: open.** Findings so far:
  - The archives of the measuring networks cover the last ten winters well (checked 2026-12-28): SLF, MeteoSwiss, DWD,
    GeoSphere Austria, the Austrian hydrographic service (eHYD, up to summer 2023) and Météo-France. Together they reach
    1,202 of 1,395 ski areas in the Alps with a station within 30 km and 250 m of the height of the runs.
  - Gaps then (before ARPA Lombardia): Italy (112 of 220 ski areas), Slovenia (6 of 26), high stations in Germany.
  - The collection "Snow cover in the European Alps" ([doi:10.5281/zenodo.5109574](https://doi.org/10.5281/zenodo.5109574))
    ends between 2016 and 2019 and is only of use for older winters.
  - No free service was found that gathers current snow depths of many networks.

## Later Ideas

- Protected areas as a further map layer (ADR-0011).
- Switch the lift movement (FR-FEAT-023) on, on desktops only or for the selected lift.
- Heights finer than Mapterhorn for single countries as `ElevationSource` adapters (ADR-0022), Japan in Mapterhorn
  once the use of its data is clarified (ADR-0046).
- Sharper peaks and ridges where Mapterhorn has 30 m data only (e.g. Chile, Turkey, Bulgaria): sharpen crests and raise summits
  to their OSM `ele` ([open-questions.md](open-questions.md) R28).
- Further networks for snow depths (Vorarlberg, Bavaria, …) as `SnowDepthSource` adapters (ADR-0043).
- Export of the model as glTF.
- Sort the list of ski areas by distance, compare ski areas side by side.
- A stage of its own for the weather in the bottom sheet on phones.

### Ideas from 2026-12-25

- **Scale in the 3D view**: shows distances, for better orientation.
- **Offline use**: save a ski area on the device in advance, as the mobile network is often missing on the mountain.
  Needs the app itself and the data of the area stored in the browser.
- **Own position** (nice to have, low priority): show the GPS position in the 3D view.
- **Summer mode** (much later): green meadows, hiking trails and bike routes.

### Landing page (2026-12-27)

- A page of its own for new visitors that presents the app: a large picture of a 3D model with the search, popular ski areas with
  pictures and a description of the features. The redirect for new visitors (FR-SEARCH-012) then leads there.

### Favourites (from the brainstorming, 2026-12-27)

- **Compare the snow**: all favourites side by side with the new snow of the next days and the snow depth.
- **Offline use** of the favourites (see above).
- **Lists of one's own**, such as "been there" and "want to go".

### Feature info (left from M6, Q10)

- Keep the selection in the URL.
- Show contact details (phone, website) in a different form than the other facts; long opening hours and addresses are
  cut off in the panel.

### App menu (from the M9 brainstorming, 2026-12-19)

- **Settings**
  - Language (German/English).
- **Help & info** (beyond the M9 entries, to be refined)
  - Controls: keyboard shortcuts and touch gestures.
  - Report a data error: link to edit OpenStreetMap at the current position.
