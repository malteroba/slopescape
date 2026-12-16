# ADR-0031: Route Relations Cut to the Tiles of the OSM Cache

- **Status:** accepted
- **Date:** 2026-12-16

## Context

Bus lines at the stops (FR-FEAT-020) come from OSM route relations (`type=route`, `route=bus`): one relation per
direction, its members the stops and platforms (nodes) and the ways the bus runs along. A route is long (Bezau –
Damüls – Faschina is about 30 km) and passes many z12 tiles of the OSM cache (ADR-0019). Overpass `out geom` returns
every route touching a tile with all its members; the extract import (ADR-0020) writes every element to every tile its
extent touches. Cached as they come, a valley's routes would be stored in full in dozens of tiles each, and for a
whole country (thousands of routes) the import would write gigabytes. Besides, `osmium export` (used by the import)
writes no relations other than areas, and the cached members carried no type and id, which matching platforms to the
bus stops of the `pois` layer needs.

## Decision

- Relation members keep their `type` and `ref` (id); node members get their position as one-point geometry, way
  members their line (as Overpass `out geom` gives them).
- A route relation is cached per tile only as far as it runs through the tile (`clipRouteToBox`): node members inside
  it, way members clipped to it (one member per piece), every member with its `index` in the whole relation. Both the Overpass path (`GetMapLayerUseCase`, before writing
  the tile) and the extract import (before spooling) cut the same way, so their entries stay alike. `mergeElements`
  joins the members of a route from several tiles again instead of keeping the first copy, sorted back into the route's order by `index`.
- The extract import reads routes in a second osmium pass: selectors of relations alone (`isRouteSelector`) are not
  given to `export` but to `tags-filter` (keeping the members) and `add-locations-to-ways --keep-member-nodes -f opl`,
  whose OPL output lists nodes, then ways with their node locations, then relations, so one streaming pass resolves
  every member.

## Consequences

- A route costs each tile only its piece; a region gets the routes through it complete within its box.
- The `bus-routes` layer is new, so no old cache entries exist for it; entries of other layers are unchanged (their
  relations are multipolygons, not cut).
- The import keeps the route ways of the extract in memory during the route pass (a few tens of MB for Austria).
- The stops of a route keep their order (stop lists in the panel); its ways are pieces, enough to highlight it.

## Alternatives Considered

- Cache routes whole and cut them only in the layer: simple, but the tile cache (and the import) would grow by the
  length of every route times the tiles it passes.
- Overpass `out geom(bbox)`: cuts on the server, but the import would still need its own cutting, and members partly
  outside come back with gaps (`null` points) instead of clean pieces.
- A route index of its own (one file per route): a second cache beside the tile cache, with its own expiry and
  import path; not worth it for one layer.
