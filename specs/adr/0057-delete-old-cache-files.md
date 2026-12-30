# ADR-0057: Delete Old Cache Files Once a Day

- **Status:** accepted
- **Date:** 2026-12-30

## Context
Expired cache entries were only overwritten when they were needed again ([ADR-0018](0018-cache-age-checked-on-read.md)), and tiles of
aerial images never expired. The cache of a public instance therefore grew without a limit, on the disk that also holds the database
of the snow depths. A region whose bounding box changes with an import left its old files behind for good.

## Decision
- At the start and then once a day, the server deletes files written more than `CACHE_CLEANUP_DAYS` (90) ago from `textures/`, `terrain/`,
  `layers/`, `map-tiles/` and `mapterhorn/`.
- A folder whose lifetime (`…_CACHE_DAYS`) is longer keeps its files for that long.
- 90 days are well above the lifetimes of 14 to 30 days, because an expired terrain grid still helps while Mapterhorn cannot be read
  ([ADR-0046](0046-mapterhorn-elevation.md)).
- Never deleted: `osm/`, which may be filled from extracts ([ADR-0020](0020-osm-tile-cache-from-extracts.md)), GLO-30 tiles, the
  OpenSkiData files and the ski-area catalog. Their number is limited by the areas in use.
- The age is the modification time of the file. Reading the creation time from every `.meta.json` would be much slower, and a copy of
  the cache without its times only keeps the files longer.

## Consequences
- + The cache only holds what was loaded in the last 90 days, plus the folders that are never cleaned.
- + Folders of older layer and terrain versions disappear by themselves.
- − No fixed upper limit: many regions in a short time still need the space.
- − Aerial images of a region in constant use are downloaded again after 90 days.
- − Empty folders stay; removing them could collide with a download that is about to write there.

## Alternatives Considered
- **Fixed limit in GB, the longest unused first:** the safest protection, but every access would have to be recorded. Possible later.
- **A command in the docs:** no code, but nobody runs it until the disk is full.
