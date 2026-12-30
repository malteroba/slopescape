# ADR-0010: Pistes as Vector Geometry with Real or Estimated Width

- **Status:** accepted
- **Date:** 2026-12-12

## Context
Pistes have to show their width (FR-FEAT-003) and stay sharp when zooming in. A raster overlay
(4096 px over the terrain bbox, ≈ 2.7 m/px for Damüls) was blurry close up. OpenSkiData runs carry
no width; OSM `width` on pistes is practically unused. About 9 % of downhill pistes (≈ 25 % in
Damüls) are mapped as areas (`area=yes`) and therefore have a real shape.

## Decision
Runs are built in the domain (`buildPistes`) as triangles and lines in the local frame:

- **Areas** are filled with their real shape. The flattened rings are regrouped by containment
  depth (even = outer, odd = hole), triangulated with `earcut` and cut along the terrain mesh, so
  each piece lies exactly in the plane of one terrain triangle; plus a draped outline.
- **Line runs** get their centre line and, where they lie outside areas, a band of an *estimated* width (20 m)
  with lower opacity (since 2026-12-30; before, a line got its band over the whole length or not at all).
- The renderer draws each surface as a transparent mesh with a per-surface stencil value, so
  overlapping triangles are blended only once.

## Consequences
- Sharp at any zoom, independent of the texture mode, no texture memory.
- Width is real only for areas; estimated bands are recognisable by their lower opacity.
  Measuring the forest gap around a run (M5) could replace the estimate later.
- New dependency `earcut` (ISC, pure algorithm, allowed in the domain).
- The renderer needs a stencil buffer (`WebGLRenderer({ stencil: true })`).
- Opacities, widths and colours are configurable via `rendering-style.json`
  ([06 – Rendering](../06-rendering.md#rendering-style)).

## Alternatives Considered
- **Raster overlay texture** – blurry when zoomed in, memory bound; replaced.
- **SDF texture** – sharper edges, but still resolution bound and more complex.
- **Stencil shadow volumes** – exact draping without cutting along the mesh, but complex and
  costly per frame.
