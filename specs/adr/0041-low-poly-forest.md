# ADR-0041: Low-Poly Forest as a Triangulation of Its Outlines

- **Status:** accepted
- **Date:** 2026-12-24

## Context
The forest canopy (ADR-0013) was the marching-squares mesh of its mask itself: two triangles per 20 m cell. On the
low-poly terrain (ADR-0023) it looked like a raster – equal squares inside, small steps along the edges – and it was the
largest single mesh next to the pistes (292 k triangles in Damüls-Mellau-Faschina, four times the terrain). The
maintainer asked for forests in the look of the terrain, if possible with more frames per second.

## Decision
- The mask stays (union of areas, clearings, smoothing, minimum patch size), but only to find the outlines; its cells no
  longer appear in the mesh, so they can be finer (`forest.cellSize` 10 m instead of 20 m, narrower aisles).
- The traced outlines are straightened by dropping corners of little area (after Visvalingam–Whyatt). A corner stays if
  another one lies in the triangle it cuts off, so outlines never cross. Growing into clearings is penalised.
- Each stand is triangulated between its outlines: earcut for a first triangulation, edge flips to the Delaunay
  criterion with the outlines as fixed edges, then insertion of about one point per `forest.facetSize` (60 m).
  Corners of the terrain mesh are preferred, so canopy facets follow the terrain's.
- Every facet has one colour. The points are not shared between facets for that (no index).

## Consequences
- + Irregular, large facets like the terrain; about a quarter of the triangles and two thirds of the memory.
- + Aisles and clearings are closer to their real width.
- − Building takes longer: 1.0 s instead of 0.4 s for Damüls-Mellau-Faschina, 0.3 s instead of 0.1 s for Obertauern (Node,
  4 slow cores), in the worker.
- − Outlines deviate from the mask by a few metres; the land-cover texture below shows the mapped edge.
- − In steep, broken terrain the ground can come through the canopy in places (below 0.05 % of the canopy area in both
  regions).

## Alternatives Considered
- **Coarser mask cells:** fewer triangles, but a coarser raster, and aisles would close.
- **Jittered mask points:** hides the raster, but saves nothing.
- **Jagged canopy with tree tops:** 30–50 % more triangles; contradicts the performance goal.
