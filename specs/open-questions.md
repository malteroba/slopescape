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

## Q7 Shared region data [before M6]
Layers and the surface painter load their data themselves; that they share requests (land cover, ski
features, buildings) relies on the HTTP adapters' `LastRequestCache`, which keeps only the last request.
M6 adds more consumers of the same data (markers, ski-area info, search within the ski area). Proposal: the
`RegionLoader` creates a `RegionData` per selection that loads each resource once, lazily, and hands it to
layers, painter and the M6 features (ADR). Open: lifetime (selection vs. texture-mode switch), whether the
adapter caches can then go.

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
| R10 | Textures in M2? | Default `basemap-ortho` (inside Austria) else `s2cloudless-2016`, optional `opensnowmap` overlay; generated `slope` and `hypsometric`. |
| R11 | How does the user pick a region? | Ski-area search by name; no 2D map (ADR-0007). |
| R12 | Search scope? | European ski areas only (configurable country list). |
| R13 | Ski areas larger than the region limit? | Use the lift extent + margin; if still too large, clip to max area centred on the lift centroid; UI shows "excerpt" hint. |
| R14 | Source of catalog, lifts and pistes? | OpenSkiData daily import (ADR-0008); Overpass only for huts/forests/peaks. |
| R15 | Packaging for deployment? | One Docker image; the backend serves the frontend (ADR-0009, [09-deployment.md](09-deployment.md)). |
| R16 | Hosting? | Own server, Docker Compose (example in README), TLS via existing reverse proxy (Traefik/nginx). |
| R17 | Code licence? | MIT (`LICENSE`). Data keeps its own licences (ODbL, Copernicus). |
| R18 | Project name? | **SlopeScape** (working title “SkiMap” collides with the data source Skimap.org). GitHub, npm, `.com`/`.de` were free on 2026-12-11. |
| R19 | Tree rendering fidelity (Q5)? | No single trees: forests are one closed low-poly canopy mesh; edge trees were tried and dropped (ADR-0013). |
