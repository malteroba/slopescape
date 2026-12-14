# ADR-0020: Fill the OSM Tile Cache from Regional Extracts

- **Status:** accepted
- **Date:** 2026-12-12

## Context
Map layers query Overpass per z12 tile (ADR-0019). A cold region costs one query per tile and layer, and
Overpass is not meant for bulk loading (usage policy ~10 000 queries/day, no bulk downloads), so loading
many ski areas in advance through Overpass is not an option. Geofabrik offers daily regional extracts
(`.osm.pbf`, Austria 780 MB, Alps 2.2 GB, Europe 33 GB) with boundary polygons (`.poly`). The server has
8 GB RAM (about 4 GB free); a developer machine has much more.

## Decision
- A backend CLI, `npm run import:osm -- <input>` (`src/import-osm.ts`), builds the OSM tile cache from an
  extract on a developer machine; the result (`$CACHE_DIR/osm/`) is copied to the server (e.g. rsync).
  It lives in the backend (not a separate app) to reuse the cache logic without sharing code across apps.
- `<input>`: a Geofabrik region (`europe/austria`), a Geofabrik `-latest.osm.pbf` URL, or a local
  `.osm.pbf` with a `.poly` next to it. Downloads are kept in `OSM_EXTRACT_DIR` and reused.
- `OsmiumExtractSource` uses osmium-tool (a developer tool, not in the Docker image): `tags-filter` with
  the selectors of all map layers, then `export -f geojsonseq` with ways as lines and multipolygon
  relations as areas, mapped to Overpass-like elements (rings → `outer`/`inner` members,
  `type=multipolygon` restored, records split at the RFC 8142 separator).
- `ImportOsmExtractUseCase` writes, for every z12 tile **completely inside** the boundary and every layer
  selector set, the entry an Overpass query would have produced (`OsmTileCache`, same keys), empty ones
  included. Elements go to every tile their extent touches. Tiles on the boundary are left to Overpass.
- Elements are grouped per tile in an on-disk spool (`ElementSpool`, NDJSON) because the export does
  not fit into memory.
- `MAP_LAYERS` (`src/map-layers.ts`) is shared by the server and the import, so both use the same
  selector hashes (folders `<layer id>-<selectors hash>`, ADR-0027). The import must run with the
  deployed code version.

## Consequences
- Austria (2026-12-12): 1 772 tiles × 5 selector sets = 8 860 entries, 6.4 million elements, 4.5 min,
  2.3 GB peak memory (osmium), 2.8 GB in `osm/` (17 720 files incl. `.meta.json`); buildings and land
  cover make up 2.8 of it. Damüls-Mellau is served without any Overpass query.
- Differences to Overpass: relations that are not multipolygons (e.g. `type=building`) are not exported
  by osmium; a way that only crosses a tile without a node in it is assigned by its extent (a superset
  of Overpass). Layer features match Overpass within a few elements (data age).
- Cached layer features (`layers/`) keep older data until they expire (`MAP_LAYER_CACHE_DAYS`).
- Refreshing means downloading the extract again (delete the file) and re-running the import.

## Alternatives Considered
- **Bulk loading via Overpass**: violates its usage policy.
- **Import on the server**: needs osmium and ~2.5 GB RAM there; the developer machine has the resources.
- **Pure Node PBF parser instead of osmium**: no external tool, but node-location storage and multipolygon
  assembly would have to be written and need far more memory.
- **Separate app under `apps/`**: would have to import backend code across app boundaries.
