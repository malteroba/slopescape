# ADR-0013: Forests as Canopy Mesh

- **Status:** accepted; the canopy mesh is replaced by [ADR-0041](0041-low-poly-forest.md)
- **Date:** 2026-12-12

## Context
Forests cover large parts of a ski area. Single instanced trees everywhere (Poisson-disk
sampling) mean tens to hundreds of thousands of instances for large regions, and the interior
of a dense forest looks like a closed canopy from above anyway.

## Decision
- The `forest` map layer (`ForestLayer`) builds one solid in the domain (`buildForest`):
  forest polygons from the land cover layer are rasterised into a mask grid (`forest.cellSize`,
  at most 1024² points), smoothed, and traced with marching squares into a canopy following the
  terrain, closed by walls down to the ground.
- Lifts, runs (except ski tours/hikes) and buildings cut aisles and clearings into the mask; since 2026-12-24 also
  roads, rivers, streams and water areas.
- Mask values close to the threshold are pushed away from it, so the traced edge never runs
  through a grid point (no vertical slivers); shared points are computed identically from every
  cell, so the mesh is closed apart from the wall bottoms below the ground.
- Single cone trees along the edges were tried and dropped for now (more triangles, little gain);
  they can return as a separate option later.
- The output is deterministic (hash-based jitter, no random seed).
- Land cover, ski features and buildings are requested once per region and shared between the
  texture and the layers (`LastRequestCache` in the HTTP adapters).

## Consequences
- Cost grows with the forest edge length, not with the forest area; one draw call.
- No single trees inside the forest; their look is approximated by height variation.
- Clearings depend on the ski feature, building, road and land cover data; what fails cuts nothing.
