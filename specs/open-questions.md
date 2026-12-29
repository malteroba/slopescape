# Open Questions

Resolve before starting the milestone in brackets. When resolved, move the answer
into the relevant spec (and an ADR if architectural) and mark the question as resolved here.

## Q1 ~~Texture provider~~ → resolved (R10) {#q1-texture-provider}
Options are documented in [05-data-sources.md §3](05-data-sources.md).

## Q2 ~~2D map library~~ → resolved (R9, superseded by R11)

## Q3 Public operation [once there is noticeable traffic]
Hosting is decided (R16). Rate limiting for a public instance is postponed (2026-12-20): the server itself is expected to
become the bottleneck first.
Note: distributing the derived OpenSkiData catalog publicly triggers ODbL share-alike.

## Q4 Missing GLO-30 tiles [later]
Fall back to GLO-90 automatically, or fail with an error? Since ADR-0046 only relevant
while Mapterhorn cannot be read, and in Japan.

## Q5 Non-blocking map layers [next step]
Map-layer requests wait until all Overpass tile queries of the region are done (minutes for a cold, large
region). Planned: the backend queues tile queries and answers before they are done; the frontend polls
or shows progress (`GET /api/v1/status` exists since 2026-12-12). Open: response while queued (202 with
progress vs. partial results), priorities (user request before prefetch), persistence of the queue.

## Q6 ~~Prefetching ski areas~~ → resolved (R24)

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
(no extra data, but invented geometry). Open: approach (peaks are loaded since M6).
Largely answered by data where a finer source covers the region (ADR-0022, M7); with Mapterhorn (ADR-0046) in most
countries; revisit for GLO-30 regions.
Since 2026-12-13 also cell diagonals along crests, crease shading, rock on sharp crests and the low-poly mesh
(ADR-0023) make ridges look sharper (Obertauern, checked by the maintainer).

## Q10 ~~Feature info, step 2~~ → resolved (R26)

## Q11 ~~Runs without difficulty~~ → resolved (R25)

## Q12 Snow depths of Vorarlberg and Bavaria [later]
The stations of both avalanche warning services are in the file of avalanche.report that we already read, but may not be used
yet: Bavaria's need consent, for Vorarlberg's no terms were found. Postponed by the maintainer (2026-12-24); both would have to be
asked. With a permission: add the operator to `AvalancheReportSnowDepthSource` and the licence to
[05-data-sources.md §5](05-data-sources.md#5-weather--m11). About 10 more ski areas in Vorarlberg would get a value.

## Resolved

| ID | Question | Decision |
|----|----------|----------|
| R1 | Where does data processing happen? | Backend fetches, clips, caches; frontend renders (ADR-0004). |
| R2 | Tech stack? | TypeScript everywhere: Fastify backend, Vite frontend, npm workspaces (ADR-0002). |
| R3 | Hexagonal scope? | Both backend and frontend (ADR-0001). |
| R4 | Initial region? | Damüls-Mellau, AT. |
| R5 | DEM source? | Mapterhorn (ADR-0046), as a fallback Copernicus GLO-30 via AWS Open Data (ADR-0003). |
| R6 | Caching? | File-system cache on disk. |
| R7 | Tests? | Vitest only. |
| R8 | Documentation language? | English. |
| R9 | 2D map library? | ~~Leaflet (ADR-0006)~~ – superseded by R11. |
| R10 | Textures in M2? | Default `basemap-ortho` (inside Austria) else `s2cloudless-2016`, optional `opensnowmap` overlay (removed 2026-12-14, FR-TEX-005); generated `slope` and `hypsometric`. |
| R11 | How does the user pick a region? | Ski-area search by name instead of drawing a rectangle on a 2D map (ADR-0007). Since 2026-12-23 also a list and a Leaflet map of all ski areas to pick from (ADR-0038, ADR-0039). |
| R12 | Search scope? | Worldwide since 2026-12-20 (before: Europe only), optionally limited by a country list; optimised for European ski areas. |
| R13 | Ski areas larger than the region limit? | Use the lift extent + margin; if still too large, clip to max area centred on the lift centroid; UI shows "excerpt" hint if lifts or downhill runs are cut off (FR-SEARCH-005). |
| R14 | Source of catalog, lifts and pistes? | OpenSkiData daily import (ADR-0008); Overpass for all other map layers (buildings, land cover, roads, peaks, points of interest, …), its cache filled from extracts (ADR-0020). |
| R15 | Packaging for deployment? | One Docker image; the backend serves the frontend (ADR-0009, [09-deployment.md](09-deployment.md)). |
| R16 | Hosting? | Own server, Docker Compose (example in README), TLS via existing reverse proxy (Traefik/nginx). |
| R17 | Code licence? | MIT (`LICENSE`). Data keeps its own licences (ODbL, Copernicus, those of the national elevation models). |
| R18 | Project name? | **SlopeScape** (working title “SkiMap” collides with the data source Skimap.org). GitHub, npm, `.com`/`.de` were free on 2026-12-11. |
| R19 | Tree rendering fidelity (Q5)? | Forests are one closed low-poly canopy mesh (ADR-0013, ADR-0041); edge trees were tried and dropped. Only trees mapped one by one in OSM are drawn as single trees (FR-FEAT-010). |
| R20 | Shared region data (Q7)? | `RegionData` per selection, layers return serialisable `LayerBuild`s, geometry built in a Web Worker (ADR-0021). |
| R21 | Run colours outside Europe? | By the run convention of the ski area from OpenSkiData; `rendering-style.json` defines only the colour values (FR-FEAT-003, 2026-12-20). |
| R22 | OpenStreetMap standard tiles as a texture? | Removed (2026-12-20): not used in the UI, and loading whole regions conflicts with the tile usage policy. |
| R23 | Load on OpenTopoMap? | One request at a time over all users, tiles cached for 30 days, full texture size kept (2026-12-20); a smaller texture would look washed out. |
| R24 | Prefetching ski areas (Q6)? | Only the OSM tile cache is filled ahead, from Geofabrik extracts (ADR-0020, `imports.sh`). Layer features are built on demand, which is fast enough: the bottleneck was Overpass (2026-12-20). |
| R25 | Runs without difficulty (Q11)? | The difficulty is estimated and marked as such in the details panel; map and ski-area card treat these runs like mapped ones (ADR-0032). |
| R26 | Feature info, step 2 (Q10)? | All points of interest are done, medical places included. Ski service panels keep all OSM details; peaks stay flags without a panel; runs mapped only as an area stay unselectable (hovering would jump between area and centre line); phones centre the selection, no more needed (2026-12-20). The remaining ideas are in the [roadmap](07-roadmap.md), "Later Ideas" → Feature info. |
