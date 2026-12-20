# Open Questions

Resolve before starting the milestone in brackets. When resolved, move the answer
into the relevant spec (and an ADR if architectural) and mark the question as resolved here.

## Q1 ~~Texture provider~~ → resolved (R10) {#q1-texture-provider}
Options are documented in [05-data-sources.md §3](05-data-sources.md).

## Q2 ~~2D map library~~ → resolved (R9, superseded by R11: no 2D map)

## Q3 Public operation [before public deployment]
Hosting is decided (R16). Open: rate limiting for a public instance.
Note: distributing the derived OpenSkiData catalog publicly triggers ODbL share-alike.

## Q4 Missing GLO-30 tiles [later]
Fall back to GLO-90 automatically, or fail with an error? (Not relevant for Austria.)

## Q5 Non-blocking map layers [next step]
Map-layer requests wait until all Overpass tile queries of the region are done (minutes for a cold, large
region). Planned: the backend queues tile queries and answers before they are done; the frontend polls
or shows progress (`GET /api/v1/status` exists since 2026-12-12). Open: response while queued (202 with
progress vs. partial results), priorities (user request before prefetch), persistence of the queue.

## Q6 Prefetching ski areas [later]
Loading the map layers of supported ski areas without user interaction. Overpass is unsuitable for bulk
loading (usage policy ~10 000 queries/day, no bulk downloads). Partly answered by ADR-0020: the OSM tile
cache is filled from Geofabrik extracts (Austria first) on a developer machine and copied to the server.
Open: which further extracts (Alps 2.2 GB, other countries), and whether the import should also build
the layer features (`layers/`) of the catalog's ski areas.

## Q7 ~~Shared region data~~ → resolved (R20)

## Q8 Level of detail [after measuring]
Which layers get LOD, tile size of the local frame, detail levels per builder, and whether the
renderer uses `THREE.LOD` or swaps tile geometry at rest (see ADR-0021, "Level of Detail"). Measure
first: frame time and GPU memory (`renderer.info`) on a phone for Damüls-Mellau-Faschina and Ski Arlberg.

## Q9 Sharp peaks [later]
GLO-30 averages over ~30 m cells, so summits lie lower than in reality and look rounded (e.g. Obertauern).
Options: (a) raise the terrain locally with a pointed cone where an OSM `natural=peak` `ele` lies above the DEM
(data-based; pistes, lifts and forest follow automatically), (b) a separate rock spike mesh like the cliff faces
(terrain unchanged, may collide with pistes/lifts), (c) sharpen local maxima detected from the DEM shape alone
(no extra data, but invented geometry). Open: approach, and whether peaks are loaded before the M6 peak markers.
Largely answered by data where a finer source covers the region (ADR-0022, M7); revisit after M7 for GLO-30 regions.
Since 2026-12-13 also cell diagonals along crests, crease shading, rock on sharp crests and the low-poly mesh
(ADR-0023) make ridges look sharper (Obertauern, checked by the maintainer).

## Q10 Feature info, step 2 [M6]
- Restaurants done (2026-12-15): a circle of 15 m around the location plus their house. Transport (bus stops,
  stations, parking) done the same way (2026-12-15). Ski services (shops, rentals, schools) done the same way (2026-12-17), with every OSM detail for now; which to
  keep is open. Open: other points of interest (safety); more facts
  (opening hours, website; OSM has them for about a third)?
- Side sheet on desktop: only once content gets long (lists of runs and lifts, huts); until then floating cards.
- Bottom sheet: keep the selected lift or run visible above the open sheet (move the camera)?
- Run groups by number can join different runs sharing a short number nearby (e.g. "1" at the Sellaronda) – refine
  (e.g. also require the same name where both have one)?
- Runs mapped only as an area (no centre line) cannot be selected.
- Keep the selection in the URL?

## Q11 Runs without difficulty [later]
- OpenSkiData's `other` (downhill runs without `piste:difficulty`) is often missing data, sometimes routes such as
  the Tauernrunde in Obertauern (16.6 km). The ski-area card (FR-SEARCH-013) leaves them out of the lengths and the
  total for now. Show them (as "No difficulty"), estimate a difficulty, or drop routes along lifts first?
- Since 2026-12-16 the map estimates a difficulty (from areas and centre lines, the run's other pieces, adjoining
  runs, else the gradient; ADR-0032, 06-rendering "Estimated difficulty") and the details panel marks it. The
  ski-area card counts them with their estimated difficulty; the map draws them like mapped runs (maintainer).

## Resolved

| ID | Question | Decision |
|----|----------|----------|
| R1 | Where does data processing happen? | Backend fetches, clips, caches; frontend renders (ADR-0004). |
| R2 | Tech stack? | TypeScript everywhere: Fastify backend, Vite frontend, npm workspaces (ADR-0002). |
| R3 | Hexagonal scope? | Both backend and frontend (ADR-0001). |
| R4 | Initial region? | Damüls-Mellau, AT. |
| R5 | DEM source? | Copernicus GLO-30 via AWS Open Data (ADR-0003). |
| R6 | Caching? | File-system cache on disk. |
| R7 | Tests? | Vitest only. |
| R8 | Documentation language? | English. |
| R9 | 2D map library? | ~~Leaflet (ADR-0006)~~ – superseded by R11. |
| R10 | Textures in M2? | Default `basemap-ortho` (inside Austria) else `s2cloudless-2016`, optional `opensnowmap` overlay (removed 2026-12-14, FR-TEX-005); generated `slope` and `hypsometric`. |
| R11 | How does the user pick a region? | Ski-area search by name; no 2D map (ADR-0007). |
| R12 | Search scope? | Worldwide since 2026-12-20 (before: Europe only), optionally limited by a country list; optimised for European ski areas. |
| R13 | Ski areas larger than the region limit? | Use the lift extent + margin; if still too large, clip to max area centred on the lift centroid; UI shows "excerpt" hint. |
| R14 | Source of catalog, lifts and pistes? | OpenSkiData daily import (ADR-0008); Overpass only for huts/forests/peaks. |
| R15 | Packaging for deployment? | One Docker image; the backend serves the frontend (ADR-0009, [09-deployment.md](09-deployment.md)). |
| R16 | Hosting? | Own server, Docker Compose (example in README), TLS via existing reverse proxy (Traefik/nginx). |
| R17 | Code licence? | MIT (`LICENSE`). Data keeps its own licences (ODbL, Copernicus). |
| R18 | Project name? | **SlopeScape** (working title “SkiMap” collides with the data source Skimap.org). GitHub, npm, `.com`/`.de` were free on 2026-12-11. |
| R19 | Tree rendering fidelity (Q5)? | No single trees: forests are one closed low-poly canopy mesh; edge trees were tried and dropped (ADR-0013). |
| R20 | Shared region data (Q7)? | `RegionData` per selection, layers return serialisable `LayerBuild`s, geometry built in a Web Worker (ADR-0021). |
| R21 | Run colours outside Europe? | By the run convention of the ski area from OpenSkiData; `rendering-style.json` defines only the colour values (FR-FEAT-003, 2026-12-20). |
| R22 | OpenStreetMap standard tiles as a texture? | Removed (2026-12-20): not used in the UI, and loading whole regions conflicts with the tile usage policy. |
| R23 | Load on OpenTopoMap? | One request at a time over all users, tiles cached for 30 days, full texture size kept (2026-12-20); a smaller texture would look washed out. |
