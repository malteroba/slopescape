# ADR-0016: One Overpass Query per Layer, Slot Check Before Each Query

- **Status:** accepted
- **Date:** 2026-12-12
- **Supersedes:** [ADR-0015](0015-one-overpass-query-per-box.md)
- **Amended by:** [ADR-0019](0019-overpass-queries-on-a-tile-grid.md) (queries and cache per z12 tile instead of per box)

## Context
ADR-0015 combined the selectors of all map layers into one Overpass query per box. The combined query is
large and slow, often hits the server-side timeout or memory limit, and if it fails all OSM layers of the
box fail together. Adding or changing one layer invalidated the cached elements of all layers. The 429s
that led to ADR-0015 came from parallel queries and from asking `overpass-api.de` without a free slot,
not from the number of queries as such.

## Decision
- `GetMapLayerUseCase` queries only the selectors of the requested layer, once per layer and box.
- Each Overpass response is cached on its own (`osm/<selectors hash>/<bbox>.json`, 365 days, see [ADR-0018](0018-cache-age-checked-on-read.md)), next to
  the layer's features (`layers/<id>/<bbox>.json`). Layers with identical selectors share one query and
  cache entry; changing a layer's selectors only re-queries that layer.
- Concurrent requests share pending loads, of the elements per query and box and of the features per
  layer and box.
- `OverpassElementSource` still runs **one request at a time** over all endpoints (queries and status
  checks). Before each query it reads the endpoint's `/api/status`: if no slot is free, the endpoint
  pauses until the first slot frees (+1 s) and a mirror is used or the query waits; an unreadable status
  does not block the query. 429 (pause ≥ 30 s / `Retry-After`), 502/503/504 backoff and mirror fallback
  are unchanged.

## Consequences
- More, smaller queries per box (one per layer, run one after another); a failing layer does not take
  the others down, and its retry does not re-download the others.
- Queries wait for a free slot instead of provoking 429s; one extra status request per query.
- Cold loading of all layers of a region takes the sum of the query times plus slot waits.

## Alternatives Considered
- **Keep one query per box** (ADR-0015): large, fragile queries; all layers fail together.
- **Fixed delay between queries** instead of the status check: either too slow or still 429s, since the
  slot cool-down depends on the server's load and the previous query's runtime.
- **Parallel queries to main and mirror**: faster, but harder to reason about against the usage policy.
