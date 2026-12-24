# ADR-0021: Shared Region Data and Layer Geometry in a Web Worker

- **Status:** accepted; one worker replaced by a pool ([ADR-0045](0045-geometry-worker-pool.md))
- **Date:** 2026-12-12

## Context
Map layers and the surface painter loaded their data themselves; that they shared requests (land cover,
ski features, buildings) relied on a `LastRequestCache` inside each HTTP adapter, invisible to the
application layer. M6 adds more consumers of the same data (markers, ski-area info, search within the
ski area) (Q7).

All layer geometry was built synchronously on the main thread. Measured on a developer machine
(2026-12-12, Node): ≈ 2.6 s for Damüls-Mellau-Faschina and ≈ 4.2 s for Ski Arlberg, mostly rocks
(up to 2.6 s), forest (≈ 1 s) and runs (≈ 0.4–0.75 s). The page freezes meanwhile; phones are slower.

## Decision
- **`RegionData`** (application service): one per region selection, created by the `RegionLoader` from
  the `RegionRequest` and the data repositories. It loads every resource at most once, on first use,
  and also offers derived data (`forestClearings`, never failing). Layers get it in `load(data)`; the
  current one is kept in `ViewerState` (`CurrentTerrain.data`) for the surface painter and, later, the
  M6 features. The HTTP adapters no longer memoise requests; repeated selections rely on the HTTP cache.
- **Declarative layers:** a loaded layer returns a `LayerBuild` – a serialisable description (builder
  kind, input data, rendering style) – instead of a `build(model)` closure. The pure domain function
  `buildLayerGeometry(build, model)` maps it to the existing builders.
- **Port `LayerGeometryBuilder`** (`build(build, model, signal?)`):
  - `WorkerLayerGeometryBuilder` runs `buildLayerGeometry` in a module Web Worker (Vite, no new
    dependency). The terrain model is posted once per model; jobs run one at a time, aborted jobs of
    superseded selections are skipped; the geometry's typed arrays are transferred back without copying.
  - `SameThreadLayerGeometryBuilder` calls it directly (fallback without `Worker`, tests).
- Each selection ticket carries an `AbortSignal`, aborted when a newer selection begins.

## Consequences
- + The page stays responsive while layers are built; the order in which layers appear is unchanged.
- + Data sharing is explicit and tested in the application layer; M6 features plug into `RegionData`.
- + Domain code is unchanged and runs in both threads.
- − The terrain model is copied into the worker once per selection (≈ 10 MB, milliseconds).
- − One worker builds layers one after another; the total time is unchanged. A worker pool can follow.
- − Selecting the same region again re-parses its data (served from the HTTP cache).
- Follow-ups: land-cover drawing and rasterisation could move into the worker (`OffscreenCanvas`);
  smaller meshes (indexed, merged) after measuring GPU memory.

## Level of Detail (prepared, decided separately)
The largest meshes are the forest canopy (up to 2.4 M vertices), the piste surfaces (up to 1 M) and the
rocks (0.7 M); the terrain itself (512², 0.2 M) is small. LOD is not part of this decision, but the
design keeps it open (Q8):
- LOD needs spatial units: layers would be built per tile of the local frame (e.g. 1 km) instead of
  per region, so distant tiles get a coarser build and tiles outside the view are culled.
  `LayerBuild` stays the input; `LayerBuildOptions` grows `tile` and `detail`.
- Builders get a detail level (e.g. forest `cellSize` × 2 / × 4, no boulders far away, simplified
  piste outlines); the domain stays pure.
- The worker can build all tiles coarse first and refine those near the camera, which also shortens
  the time until the first layers appear. The renderer swaps tile geometry when the camera rests.

## Alternatives Considered
- **Keep the adapter caches:** sharing would stay implicit and limited to the last request.
- **Build geometry in the backend:** meshes are far larger than their input (2.4 M forest vertices) and
  depend on the client-side rendering style and vertical exaggeration.
- **Time slicing on the main thread:** every builder would need to become incremental; still competes
  with rendering.
