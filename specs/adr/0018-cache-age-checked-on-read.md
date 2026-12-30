# ADR-0018: Cache Entries Store Their Creation Time; Max Age Is Checked on Read

- **Status:** accepted; Mapterhorn elevation tiles expire too ([ADR-0046](0046-mapterhorn-elevation.md))
- **Date:** 2026-12-12
- **Amended:** 2026-12-30 – old files are deleted, also imagery tiles ([ADR-0057](0057-delete-old-cache-files.md)).
- **Amended:** 2026-12-20 – entries may be compressed (`<key>.zst`), the sidecar keeps its name
  ([ADR-0036](0036-compressed-cache-entries.md)).

## Context
`FileSystemBlobCache` stored an `expiresAt` per entry, fixed by the TTL at write time. Changing a
lifetime in code or configuration (e.g. keeping Overpass responses longer) did not affect entries that
were already cached, so the longer lifetime only paid off after all old entries had expired once.

## Decision
- `BlobCache.put(key, data)` records the creation time (`<key>.meta.json`: `{ "createdAt": <epoch ms> }`);
  it takes no TTL.
- `BlobCache.get(key, { maxAgeMs })` treats entries older than `maxAgeMs` as missing; without
  `maxAgeMs` entries never expire. The reader owns the lifetime.
- Entries written before this change (sidecar with `expiresAt`, or no sidecar) are aged by their file
  modification time.
- Lifetimes are configurable in days: raw Overpass elements `OSM_ELEMENTS_CACHE_DAYS` (365), map-layer
  features `MAP_LAYER_CACHE_DAYS` (14), rendered textures `TEXTURE_CACHE_DAYS` (30),
  finished terrain grids `TERRAIN_CACHE_DAYS` (30), OSM/OpenTopoMap
  tiles `MAP_TILE_CACHE_DAYS` (30); imagery tiles and DEM tiles never expire.

## Consequences
- A changed lifetime applies to existing entries at once, in both directions.
- Every entry gets a sidecar file, also those that never expire (more small files in the cache).
- Expired entries are still not deleted; they are overwritten on the next load. (Since [ADR-0057](0057-delete-old-cache-files.md),
  old files are deleted once a day.)

## Alternatives Considered
- **Keep `expiresAt`**: a new lifetime only applies to new entries.
- **File modification time only, no sidecar**: fewer files, but copying the cache without preserving
  timestamps would reset all ages.
