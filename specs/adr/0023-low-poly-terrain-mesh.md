# ADR-0023: Low-Poly Terrain as a Simplified Delaunay Mesh

- **Status:** accepted
- **Date:** 2026-12-13

## Context
Forests, rocks, cliffs and buildings are low-poly solids with flat shading (M5); the land-cover texture uses
flat colours. The terrain is still a regular grid of up to 1024 samples per axis (≈ 9 m with BEV data,
ADR-0022), smooth-shaded with crease shading at sharp edges. Flat-shading this grid does not look low-poly:
the facets are tiny and uniform, from afar they read as grain, close up as a raster. A low-poly look needs few,
large facets in even terrain and small ones only where the shape demands it (ridges, edges, gullies).

Options were a simplified mesh as the rendered geometry, facet normals of a simplified mesh only in the
shading (fine geometry kept), or a uniformly coarser grid. The maintainer chose the simplified mesh, and a
Delaunay triangulation over a right-triangle hierarchy (RTIN, "Martini") for its organic look.

## Decision
- **Simplified surface in the frontend domain:** `buildTerrainMesh(grid, maxErrorM)` triangulates the elevation
  grid by greedy insertion into a Delaunay triangulation (Garland & Heckbert, as in "Delatin"): start from the
  four corners, repeatedly insert the sample with the largest vertical error against the current triangles,
  restore the Delaunay property by edge flips, stop when no sample deviates more than `maxErrorM` (true
  metres, before vertical exaggeration). Every mesh vertex is a grid sample; the grid edges are kept as mesh
  edges, so the base walls close the solid. Own implementation, no dependency (domain rule).
- **`TerrainModel` keeps both:** the regular grid (`width`, `height`, per-sample elevations, colours, uvs) for
  analyses that need it (slope colours, ground image, crests), and the rendered surface: `indices` hold the
  mesh triangles over the grid vertices (`surface: 'simplified'`), so per-sample colours and uvs stay as they
  are; unused grid vertices only cost buffer memory. `maxErrorM = 0` keeps today's full grid (cell diagonals
  following ridges, crease shading).
- **Everything on the terrain follows the mesh:** `terrainHeightAt` interpolates in the mesh triangle containing
  the point, found through a bucket index of the triangles (uniform buckets over the bounds). Draped layers,
  camera collision and raycast already use it. The piste surfaces are cut along the mesh triangles instead of
  grid cells (`cellSplitsNorthWestToSouthEast` is replaced). Base walls use the mesh vertices on the grid edges.
- **Flat shading** of the simplified surface (crease shading with a crease angle of 0°, the same face normals as
  `flatShading`); the configured crease angle only applies to the full grid.
- **In the Web Worker:** the mesh is built in the existing geometry worker (ADR-0021) as a new job kind before
  the layers, which need it for draping; same-thread fallback as for layers.
- **Style:** `terrain.maxErrorM` in `rendering-style.json`; the default is tuned in the browser.

## Consequences
- + A real low-poly look: straight ridge lines, faceted silhouettes, consistent with forests and rocks.
- + Far fewer triangles in even terrain (expected one to two orders of magnitude), so faster rendering and less
  GPU memory, above all on phones (NFR-PERF-006).
- + Analyses keep the full-resolution grid; the texture (land cover, rock on slopes and crests) stays as
  detailed as before and is drawn on the facets.
- − Draping follows planar facets: a piste or forest over a large facet lies on a plane the real ground does not
  have; with a small `maxErrorM` the deviation stays below it by construction.
- − Building the mesh costs time per region (to be measured; target well below a second for 1024² in the
  worker); the layers start after it.
- − `terrainHeightAt` needs the triangle index instead of a constant-time grid lookup; still O(1) per query on
  average.
- − More domain code: Delaunay insertion with edge flips, triangle index, cutting piste triangles along mesh
  triangles; covered by unit tests (error bound, Delaunay property, closed boundary, height lookup).
- Measured 2026-12-13 (Node, desktop), Obertauern BEV 1024 × 685 (≈ 9 m, 1.4 M triangles in the full grid):
  max. error 1 m → 346 k triangles in 1.9 s, 2 m → 170 k in 0.9 s, 4 m → 75 k in 0.6 s, 8 m → 30 k in 0.3 s.
- Follow-up: level of detail (ADR-0021, Q8) can use different `maxErrorM` per tile later.

## Alternatives Considered
- **RTIN / Martini** (right-triangle hierarchy): fastest and simplest, but all edges at 0°/45°/90° look technical,
  and it needs square 2ⁿ+1 grids (API change); rejected by the maintainer.
- **Facet normals only in the shading** (fine geometry, normals of a simplified mesh as a texture): layers
  untouched, but silhouettes stay round, a mix of styles.
- **Uniformly coarser grid with flat shading:** trivial, but loses detail everywhere including the ridges and
  looks like a raster, not designed facets.
- **Simplify in the backend:** the mesh depends on a rendering-style value and the analyses need the full grid
  anyway; it would add a second payload (same reasoning as ADR-0021).
