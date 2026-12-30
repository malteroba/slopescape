# ADR-0058: API Key for the Operator's Endpoints

- **Status:** accepted
- **Date:** 2026-12-30

## Context
Raw OSM answers stay cached for up to 365 days, while lifts and runs are imported anew several times a day. When a lift is rebuilt,
its line is new but its station still stands in the old place (seen at the Koblatbahn on the Nebelhorn). So far the only remedy was
to delete the right cache files on the server by hand. Until now the API was public and read-only; a public endpoint that loads data
again would let anyone cause any number of Overpass queries and get the server blocked there.

## Decision
- `POST /api/v1/ski-areas/{id}/layers/{layer}/refresh` loads one map layer of a ski area from Overpass again
  (`RefreshMapLayerUseCase`).
- Endpoints for the operator need the key `ADMIN_API_KEY` in the header `X-API-Key`. Without the variable they are not registered and
  answer `404`. Keys are compared in constant time and never logged.
- The answer is `202` at once, because Overpass is asked one tile at a time and may take minutes. The result is in the log, the queue
  in `GET /api/v1/status`.
- A cached tile is replaced once its new answer is there, the features of the region once all tiles are. If Overpass fails, the old
  features stay.

## Consequences
- + Outdated objects of one ski area can be corrected without access to the server's files.
- + Further operator endpoints can use the same key.
- − One key for everything, without users or roles; whoever has it can cause Overpass queries.
- − Ski areas that share a tile get its new data only when their own cached features expire (`MAP_LAYER_CACHE_DAYS`, 14 days), and
  browsers keep a layer for up to 24 hours.

## Alternatives Considered
- **`Authorization: Bearer`:** reserved for access tokens, should the app get OAuth one day.
- **A command on the server**, like `import:osm`: no key, but needs a shell in the container.
- **A shorter `OSM_ELEMENTS_CACHE_DAYS`:** many more Overpass queries for data that rarely changes.
