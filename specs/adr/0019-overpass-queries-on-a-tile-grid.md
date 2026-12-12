# ADR-0019: Overpass Queries on a Web Mercator z12 Tile Grid

- **Status:** accepted
- **Date:** 2026-12-12
- **Amends:** [ADR-0016](0016-one-overpass-query-per-layer.md)
- **Extended by:** [ADR-0020](0020-osm-tile-cache-from-extracts.md) (tiles filled from OSM extracts)

## Context
Map layers queried Overpass with the exact bbox of the region and cached the response under that bbox.
Neighbouring or overlapping ski areas, and any slightly different `?bbox=`, queried the same OSM data
again. Overpass itself has no grid; any box is accepted.

## Decision
- `GetMapLayerUseCase` covers the region with Web Mercator tiles of zoom **12** (`OSM_QUERY_ZOOM`,
  ~6.7 km × 6.7 km in the Alps) and queries each tile with the tile bounds, per layer selectors.
- Each tile response is cached on its own: `osm/<selectors hash>/12/<x>/<y>.json` (365 days,
  `OSM_ELEMENTS_CACHE_DAYS`). Concurrent loads of the same tile and selectors share one query.
- The elements of all tiles are merged without duplicates (type + id; ways and relations across a tile
  edge come with every tile), filtered to those whose extent overlaps the region, and turned into the
  layer's features, which are still cached per region (`layers/<id>/<bbox>.json`).

## Consequences
- Overlapping and neighbouring regions reuse cached tiles; a region only queries tiles nobody loaded yet.
- A cold region needs one query per tile and layer (≤ ~25 tiles for the largest allowed region), run one
  at a time; the first load of a large region takes longer.
- Tiles fetch data outside the region (up to one tile on each side); responses are larger in total.
- If one tile fails, the layer fails; tiles loaded before are cached, so a retry only queries the rest.
- Changing the zoom invalidates all cached tiles (different keys).
- Existing per-bbox entries (`osm/<hash>/<bbox>.json`) are no longer read and expire.

## Alternatives Considered
- **z11** (~13 km tiles): fewer queries, but four times the area per query and much more data outside
  the region; forest queries risk Overpass timeouts.
- **Degree grid as for Copernicus (1° × 1°)**: ~8 000 km² per cell in the Alps, far too large for one query.
- **Configurable zoom**: not needed yet; a change would discard the tile cache anyway.
