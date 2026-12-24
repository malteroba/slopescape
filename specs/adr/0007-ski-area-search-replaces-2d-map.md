# ADR-0007: Ski-Area Search replaces 2D Map Selection

- **Status:** accepted; “no 2D map” no longer holds for browsing the ski areas
  ([ADR-0039](0039-ski-area-map-with-leaflet.md))
- **Date:** 2026-12-10
- **Supersedes:** [ADR-0006](0006-leaflet-2d-map.md)
- **Amended:** 2026-12-20 – the catalog is worldwide by default (FR-SEARCH-002); Europe stays the focus of
  optimisation ([00-vision.md](../00-vision.md#geographic-scope)).

## Context
M3 originally planned a 2D map (Leaflet) on which the user draws a rectangle. Users think in
terms of ski areas ("Damüls-Mellau", "Ischgl"), not rectangles. The extent of a ski area can be
derived automatically from its lifts and runs in open data (OpenSkiData, see ADR-0008), so manual
drawing is unnecessary. Scope is limited to **European** ski areas for now.

## Decision
- Replace the 2D map picker with a **ski-area search** (name search with autocomplete).
- There is **no 2D map** in the app. Leaflet is not a dependency.
- The backend serves a search catalog of European ski areas (`GET /api/v1/ski-areas`), each with
  a precomputed region bbox (lift/run extent + margin, see [03-domain-model.md](../03-domain-model.md)).
- Ski areas exceeding `RegionLimits` are **clipped** to a box of the maximum area centred on the
  lift centroid; the UI shows an "excerpt" hint.
- The frontend inbound adapter `SkiAreaSearchBox` calls `SearchSkiAreasUseCase` (outbound
  `SkiAreaCatalogRepository`) and then the unchanged `SelectRegionUseCase`.
- The selected ski area is encoded in the URL (`?skiArea=<stableId>`).

## Consequences
- + Simpler UX and smaller bundle (no map library).
- + `SelectRegionUseCase` is unchanged; only a new inbound adapter and a catalog port are added.
- − Arbitrary regions without a ski area cannot be selected. A debug query parameter
  `?bbox=minLon,minLat,maxLon,maxLat` remains possible for development.
- − Very large ski areas (13 in Europe, e.g. Dolomiti Superski) only show an excerpt.

## Alternatives Considered
- Leaflet rectangle picker (ADR-0006): more effort, worse UX for the main use case.
- Search + 2D map: more flexibility, but adds a second map stack without clear need.
- Live search via Nominatim/Overpass: Nominatim does not index ski-area polygons reliably;
  Overpass is often overloaded (HTTP 502) and slow for name search.
