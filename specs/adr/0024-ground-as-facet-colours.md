# ADR-0024: Ground as Facet Colours, Land Cover as a Transparent Texture

- **Status:** accepted; the choice of colours and the mapped rock, scree and grassland are superseded by
  [ADR-0042](0042-ground-from-relief.md), the transparent texture by [ADR-0050](0050-land-cover-with-sharp-edges.md)
- **Date:** 2026-12-13

## Context
On the low-poly terrain (ADR-0023) the unmapped ground (snow tinted by elevation, rock on steep slopes and sharp
crests) was drawn triangle by triangle into the land-cover texture, below the OSM areas. With up to 200 k
triangles this was the most expensive main-thread step of a load: Ski Arlberg rasterised the texture in 0.9 s on a
desktop and 1.8 s on a phone, while the page did not respond. The facet edges were also only as sharp as the
texture resolution. A benchmark in Chromium showed that batching the triangles by colour into one canvas path is
about 7× slower still; an own scanline rasteriser would be about 4× faster than per-triangle canvas calls, but
still repeats in pixels what the mesh already describes.

## Decision
- On the low-poly surface the ground is a colour per facet of the terrain mesh (`groundFacets`, `facetChannels`),
  set as vertex colours of a non-indexed surface geometry (three vertices of their own per triangle). It is shown
  as soon as the terrain is built, before the OSM land cover is loaded (`SurfaceAppearance` `facet-colors`).
- The land-cover texture then holds only the mapped OSM shapes on a transparent canvas (`background` undefined,
  no `ground`); forest aisles erase to transparent. The renderer lays it over the facet colours by its alpha
  (`image` with `facetColors`; shader patch `withGroundUnderMap`, premultiplied alpha so that filtering does not
  darken shape edges) instead of multiplying both.
- Rock of the ground has its own colour (`landCover.groundRock`), so mapped rock areas (`colors.rock`) can be
  told apart from it.
- The full grid (`maxErrorM = 0`) keeps the ground image in the texture.

## Consequences
- + Rasterising the land cover for Ski Arlberg dropped from 0.9 s to 0.3 s on the desktop; the ground no longer
  depends on the texture size and its facet edges are exactly sharp.
- + The relief is visible before the OSM data arrives.
- − GPU memory of the surface grows: three vertices per triangle instead of shared ones (≈ 600 k vertices for Ski
  Arlberg instead of ≈ 100 k), and a vertex-colour change is expanded per corner.
- − A shader patch on the terrain material, to be checked on three.js updates (like the crease shading).

## Alternatives Considered
- **A separate rock mesh over the terrain:** coplanar with the terrain (z-fighting, depth offsets against pistes
  and aisles), would cover mapped OSM areas and splits the surface for height lookups and edges.
- **Own scanline rasteriser into the texture:** faster than canvas, but the texture still limits the facet edges
  and the work stays on the main thread unless moved to the worker.
- **Batching the canvas paths by colour:** measured about 7× slower than drawing triangle by triangle.
