# ADR-0015: One Overpass Query per Box for All Map Layers

- **Status:** superseded by [ADR-0016](0016-one-overpass-query-per-layer.md)
- **Date:** 2026-12-11

## Context
ADR-0011 let every map layer query Overpass separately. Loading a region therefore sent one query per
layer (four with buildings, land cover, trees and avalanche barriers) for the same box. Overpass blocked
us (HTTP 429, refused connections), and its usage policy asks for few queries and caching.

## Decision
- `GetMapLayerUseCase` queries the union of the selectors of **all** registered layers once per box and
  caches the raw OSM elements (`osm/<selectors hash>/<bbox>.json`, TTL 14 days).
- Each layer takes the elements matching its own selectors (`matchesAnySelector`) and caches its features
  as before (`layers/<id>/<bbox>.json`).
- Concurrent requests share pending loads, of the elements per box and of the features per layer and box.
- The selectors hash is part of the key, so adding a layer or changing selectors queries again instead of
  serving elements without the new tags.

## Consequences
- One Overpass query per box instead of one per layer; later layers and restarts are served from the cache.
- A combined query is larger and slower; if it fails, all OSM layers of the box fail together.
- Raw elements and features are both cached, so the cache holds roughly twice the OSM data.
- Adding a layer invalidates the element cache of all boxes once.

## Alternatives Considered
- **Queries per layer with only feature caching** (ADR-0011): four times the queries for each region.
- **Snapping boxes to a fixed grid** to share the cache between overlapping regions: more reuse, but more
  data per query and clipping logic; deferred.
