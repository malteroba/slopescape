# Roadmap

## M0 – Project Setup `planned`

- npm workspaces monorepo (`apps/backend`, `apps/frontend`, `packages/contracts`).
- `tsconfig.base.json` (strict, ESM, `moduleResolution: bundler`/`nodenext`).
- ESLint (typescript-eslint, boundary rules), Prettier, Vitest workspace.
- Root scripts: `dev`, `build`, `test`, `lint`, `typecheck`, `format`.

**Done when:** `npm run lint && npm run typecheck && npm test` pass on an empty skeleton;
`npm run dev` starts backend + frontend with `/api` proxy.

## M1 – Hard-coded Region in 3D `planned`

- contracts: terrain DTOs + binary codec (+ tests).
- Backend domain: `BoundingBox`, `RegionLimits`, `DemTileId`, `GridSpec`, `ElevationGrid`,
  `resampleGrid`, `mosaic`, `fillNoData`, `computeTargetGridSpec`.
- Backend application: `TerrainService`, `RegionService` + ports.
- Backend adapters: `CopernicusCogTileSource`, `FileSystemBlobCache`, `StaticRegionCatalog`,
  Fastify routes `/regions`, `/terrain`, `/attributions`, problem+json error handler.
- Frontend domain: `LocalProjection`, `TerrainModel`, `HypsometricPalette`, `initialViewFor`.
- Frontend adapters: `HardcodedRegionSelector`, `HttpTerrainRepository`, `ThreeSceneRenderer`
  (OrbitControls, collision, reset view), `DomAttributionView`, loading/error indicator.

**Acceptance criteria**
1. Opening the app shows Damüls-Mellau as a 3D terrain within 10 s (cold cache).
2. Rotate, zoom, pan work with mouse and touch; camera cannot go below terrain.
3. "Reset view" restores the initial camera.
4. Copernicus attribution is visible.
5. A second backend start serves the terrain from disk cache without network access.
6. Requesting a bbox > 400 km² returns HTTP 422 problem+json.

## M2 – Map Texture & Keyboard Camera `planned`

- `/texture` endpoint (`XyzTileTextureSource` for `basemap-ortho`, `s2cloudless-2016`, `opensnowmap`),
  provider fallback by coverage, overlay compositing, caching, attribution.
- Texture modes: Aerial, Aerial + pistes, Slope angle, Elevation; vertical exaggeration slider; WASD fly controls.

## M3 – Region Selection on 2D Map `planned`

- 2D map view with **Leaflet** (ADR-0006) and a rectangle selection tool.
- Shows region limits live (area, red when too large).
- Predefined regions list from `/regions`.
- Selected region is encoded in the URL (`?bbox=...`) for sharing.
- `LeafletRegionPicker` inbound adapter replaces `HardcodedRegionSelector` in `main.ts` – no domain/application changes.

## M4 – Lifts, Pistes, Huts `planned`

- `OverpassMapFeatureSource`, `/features` endpoint, OSM attribution.
- 3D lift lines with stations and labels; pistes coloured by difficulty; hut markers.
- Layer toggles; click/hover shows feature info.

## M5 – Forests & Trees `planned`

- Forest polygons → tree instances (Poisson-disk sampling inside polygons, density
  configurable, deterministic seed), `InstancedMesh` with 2–3 low-poly tree models.
- LOD / distance culling for performance.

## Later Ideas

- Sun position by date/time (shadows), snow coverage styling.
- GLO-90 fallback for unavailable GLO-30 tiles.
- Export of the model as glTF.
- Docker image / deployment.
