# ADR-0012: Land Cover as a Client-Side Texture

- **Status:** accepted
- **Date:** 2026-12-16

## Context
With pistes, lifts and buildings in 3D, satellite and map textures look busy. M5 replaces them
by default with a stylised low-poly look: flat colours per land-cover kind from OSM. Options were
(a) a backend-rendered raster via `/texture`, (b) coloured vertices per terrain triangle, or
(c) vector data drawn into a texture in the browser.

## Decision
- The backend serves land cover as a regular map layer (`/api/v1/layers/landcover`,
  [ADR-0011](0011-map-layers.md)): clipped polygons and waterway lines.
- The frontend lays out the drawing in the domain (`landCoverDrawing`) and rasterises it with the
  2D canvas API (port `LandCoverRasterizer`, adapter `CanvasLandCoverRasterizer` on
  `OffscreenCanvas`); the result is an `ImageBitmap` image surface for the `landcover` texture
  mode, which becomes the default.

## Consequences
- Colours are a rendering-style concern (`landCover` in `rendering-style.json`), changeable
  without a backend change or rebuild; no raster dependency (e.g. a canvas library) in the backend.
- Sharp edges independent of the terrain mesh resolution, unlike vertex colours.
- The same vector data can feed the tree layer (forest polygons) later.
- Payload is larger than a raster for big regions (~1 MB gzip for Damüls-Mellau); the backend
  and browser caches make repeat loads cheap.
