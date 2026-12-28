# ADR-0039: Map of Ski Areas with Leaflet

- **Status:** accepted
- **Date:** 2026-12-23

## Context
The list of ski areas (FR-SEARCH-015) gets a second tab with a map (FR-SEARCH-017): about 3,700 positions on a map image, moved
and zoomed by mouse, touch and keyboard, with names for as many ski areas as fit. The project avoids new dependencies.

## Decision
- **Leaflet 1.9** (BSD-2-Clause, no dependencies of its own) draws the map: tiles, gestures, keyboard, zoom animation,
  attribution. Agreed with the maintainer as an exception to avoiding dependencies. It is wrapped by one adapter
  (`DomSkiAreaMap`) behind the interface `SkiAreaMap`.
- Leaflet and the adapter are a chunk of their own, loaded when the map tab is first shown.
- Amended 2026-12-27: dots and country borders are drawn by own layers on a canvas (`CanvasLayer`) in every frame of a zoom; the
  renderers of Leaflet scale the finished picture, so dots and lines swelled and blurred until the zoom ended.
- The dots are drawn on a canvas and are not interactive; a click selects the nearest dot within reach, which suits fingers.
  Names are DOM markers, so they can have the focus. Which of them fit is decided by `domain/ski-areas/ski-area-map.ts`, not by a plugin.
- Map images: **EOX Terrain Light** (OpenStreetMap and elevation data), a quiet relief map without names. They go **through the
  backend** (`GET /api/v1/base-map/{z}/{x}/{y}.jpg`), cached like the other tiles: the visitors' browsers contact no third party
  (as with fonts and textures), and EOX gets each request once. The
  address ends in `.jpg`, so a CDN that caches by file name (e.g. Cloudflare) can keep the images and spare the server's upload. `BASE_MAP_DELIVERY=direct`
  makes the browsers load them from EOX instead. Dark mode inverts the images by a CSS filter.
- Country borders (added 2026-12-26) are lines on a canvas of their own (`BorderLayer`, a layer of Leaflet), from a file shipped with the app
  (`apps/frontend/src/assets/country-borders.json`, loaded with the map), as the images have none.
- Details of the chosen ski area use the card and the bottom sheet of the 3D view (`renderSkiAreaCard`, `DomBottomSheet`), in
  instances of their own. Amended 2026-12-24: except on phones and tablets they are a side sheet that shares its place with the
  filters, and the card has a layout of its own (`sections`), see [06-rendering.md](../06-rendering.md).
  Amended 2026-12-28: the details (`DomSkiAreaDetails`) belong to list and map alike and no longer share their place with the filters,
  which are a modal side sheet or, on extra-wide screens, a column at the right.

## Consequences
- + Gestures and tile handling are proven code; the start screen and the 3D view load nothing more.
- − About 45 kB (gzip) of code and 6 kB of styles for the map; `leaflet` and `@types/leaflet` have to be kept up to date.
  Leaflet 2 is in beta; the API used here also exists there as classes.
- − About 140 kB (gzip) of country borders for the map; changes of borders need a new file.
- − Images not yet cached anywhere take the detour browser, backend, EOX.
- − Map tiles cost disk space in the cache; the maximum zoom of 9 limits them to ≈ 0.3 GB around all
  ski areas and ≈ 3.5 GB for the whole world (estimated from samples; zoom 11: ≈ 1.2 GB and ≈ 55 GB). At its
  closest zoom of 10 the map enlarges the tiles, so it is a little softer there. About 7 % of the ski areas are then still
  less than 12 px from a neighbour; list and search tell them apart.

## Alternatives Considered
- **An own map** of tiles, canvas and pointer events: no dependency, but gestures, inertia, zoom animation and keyboard would
  have to be written and tested on many devices.
- **MapLibre GL**: made for vector tiles, several times the size and a second WebGL context next to the 3D view.
- **Clusters of pins** (plugin): hide where the ski areas are; dots with the names of the largest ones show it at a glance.
- **Country borders from the overlay tiles of EOX**: come with place names and borders at sea, in a fixed orange, and double
  the number of tiles. **From Natural Earth** (1:10 million): public domain and smaller, but in the Alps visibly off the ridges.
- **Tiles directly from EOX**: less load for the backend, but passes on the visitors' IP addresses, and areas already seen by
  others are gone while EOX is down. Both were tried and load well; therefore a setting, not the default. It is the way out if
  the server's upload becomes the bottleneck.
