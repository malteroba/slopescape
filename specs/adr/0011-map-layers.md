# ADR-0011: Generic Map Layers

- **Status:** accepted
- **Date:** 2026-12-12

## Context
After lifts and runs, more things are to be drawn on the terrain: buildings now, later 3D markers,
lakes and trees. Each addition so far touched the region loader, the scene renderer port, the
viewer state and the use cases (`showFeatures`, feature attributions, a `features` dependency).

## Decision
- **Frontend:** every overlay is a `MapLayer` (`id`, `title`, `load(request) → LoadedLayer |
  undefined`); a `LoadedLayer` has an attribution and `build(model) → LayerGeometry` made of the
  primitives `lines`, `surfaces` and `solids`. `RegionLoader` loads all registered layers in
  parallel with the terrain, isolates their failures and calls `SceneRenderer.showLayer(id,
  geometry)`. Layers are registered only in `main.ts`.
- **Backend:** OSM-based layers are a `MapLayerDefinition` (Overpass selectors + pure domain
  `toFeatures`), served by one use case (`GetMapLayerUseCase`, cached per layer and bbox) and one
  route `GET /api/v1/layers/{layer}`; the contract maps layer ids to DTO types.

## Consequences
- A new layer needs no change to the loader, the renderer, the state or the use cases.
- The renderer only has to support new primitive kinds (e.g. instanced meshes for trees).
- Each layer requests its data separately (one Overpass query per layer and bbox, cached).
  Superseded by [ADR-0015](0015-one-overpass-query-per-box.md) (one query per bbox for all layers), which in turn
  was superseded by [ADR-0016](0016-one-overpass-query-per-layer.md) (one query per layer again, each response cached).
