# ADR-0033: Aerial texture as a per-pixel mosaic of several providers

- **Status:** accepted
- **Date:** 2026-12-18

## Context
The aerial texture used one base source for the whole region: the first whose coverage contained the bbox and
that had imagery for every tile. basemap.at (0.3 m) covers Austria only, so every region that crosses the border
fell back to Sentinel-2 cloudless (~10 m), e.g. Fellhorn/Kanzelwand (Kleinwalsertal + Oberstdorf), which looked
washed out even with 8192 px textures. Bavaria publishes its orthophoto (20–40 cm) as open data (CC BY 4.0) via WMTS.

## Decision
- `GetTextureUseCase` combines the base sources of a composition per pixel: each pixel comes from the first source
  in the list with imagery there. Sources are rendered one after the other at `min(zoom, maxZoom)`; each later one
  only requests tiles inside its coverage that cover still transparent pixels, and is composited below the image so far.
- "No imagery" is transparency: tiles a source does not have are missing; white (Poland: also black) areas at the tile edge (≥ 1 % of the
  tile, plus a 2 px fringe) become transparent.
- Providers may be XYZ, TMS (`{-y}`) or WMS (`{bbox}` in EPSG:3857), so services that only offer WMS can be used.
- The aerial composition is `basemap-ortho`, `bavaria-ortho`, `bw-ortho`, `south-tyrol-ortho`, `ign-ortho`,
  `cuzk-ortho`, `zbgis-ortho`, `gugik-ortho`, `pnoa`, `usgs-imagery`, `usgs-imagery-alaska`, `gsi-ortho`, `swissimage`,
  `s2cloudless-2016` (extended 2026-12-20 by Baden-Württemberg, Slovakia, Poland, USA and Japan). SWISSIMAGE comes last
  of the orthophotos because it holds coarse imagery around Switzerland instead of none; Poland comes after Czechia and
  Slovakia because its imagery ends in a black band beyond the border.
- Only sources that delivered tiles are reported and attributed; the cache keeps that list next to the texture.

## Consequences
- Border regions get the best imagery on each side; a visible seam remains where photos of different dates and
  colours meet.
- Further national orthophotos (e.g. swisstopo SWISSIMAGE) are one provider configuration each.
- A large saturated white area at a tile edge inside a photo would still be replaced by the next source.
- Rendering is sequential per source; tiles already covered by a preferred source are not downloaded.

## Alternatives Considered
- Clip by country polygons: exact, but needs border geometry and still fails where a provider has gaps.
- Per-tile choice (whole tiles from one source): leaves white wedges in tiles straddling the border.
