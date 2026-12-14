# ADR-0027: Name OSM Cache Folders after Their Map Layer

- **Status:** accepted
- **Date:** 2026-12-14

## Context
The OSM tile cache stored every query under `osm/<selectors hash>/12/<x>/<y>.json` (ADR-0019). The hash
makes changed selectors query again instead of serving incomplete cached tiles, but nobody can tell from
the folder name which layer it holds. That gets in the way when copying parts of an imported cache
(ADR-0020) or cleaning up folders of outdated selectors.

## Decision
- Folders are named `<layer id>-<selectors hash>`, e.g. `osm/landcover-cf179235/12/2159/1434.json`
  (`OsmTileCache.folder()`). The hash stays, so changed selectors still get a new folder.
- Every layer has its own folder; layers with identical selectors no longer share a query. The extract
  import still reads and spools such layers once and writes the result to each layer's folder.

## Consequences
- Existing caches have to be renamed once (`<hash>` → `<layer id>-<hash>`), otherwise all tiles are
  queried again. Folders of outdated selectors are recognisable by their layer name.
- Two layers with the same selectors would cost two Overpass queries per tile; no layers do today.

## Alternatives Considered
- **Layer ID only** (`osm/landcover/`): readable, but changed selectors would serve cached tiles without
  the new elements until they expire (365 days) unless someone deletes the folder by hand.
- **Hash only** (status quo): unreadable folder names.
