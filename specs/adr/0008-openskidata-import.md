# ADR-0008: OpenSkiData Import for Ski Areas, Lifts and Runs

- **Status:** accepted
- **Date:** 2026-12-10
- **Amended:** 2026-12-20 – the country filter is optional and empty by default (worldwide, FR-SEARCH-002).
- **Amended:** 2026-12-20 – connected ski areas share a region, cut neighbours can be hidden
  ([ADR-0035](0035-connected-ski-areas.md)).

## Context
Ski-area search (ADR-0007) needs a catalog of ski areas with names, countries and extents.
M4 needs lifts and runs. OSM raw data via Overpass is unreliable (frequent HTTP 502 "at capacity")
and needs clustering to know which lift belongs to which ski area. OpenSkiData
(openskidata.org, the data behind OpenSkiMap.org) publishes daily, cleaned, clustered GeoJSON of
ski areas, lifts and runs worldwide under ODbL.

## Decision
- The backend imports OpenSkiData `ski_areas`, `lifts` and `runs` GeoJSON via a periodic
  **import job** (at most once per day, as required by the terms of use; checks
  `metadata.json` first) behind the outbound port `SkiDataSource`.
- The import is **streamed** (runs ≈ 880 MB) and filtered to European countries
  (configurable ISO 3166-1 list), `status = operating` and named ski areas.
- Output is a derived, compact catalog stored via `BlobCache`:
  - a search index (`SkiArea` records with precomputed region bbox),
  - per-ski-area lift and run feature files (M4).
- A feature file holds every operating lift and run whose extent intersects the ski area's
  **region bbox**, not only those linked to the area: neighbouring and overlapping areas
  (e.g. Damüls / Damüls-Mellau-Faschina) and the ≈ 14 % unlinked runs would otherwise leave
  gaps in the rendered region. Lift counts for duplicate resolution and ranking stay link-based.
- The catalog version combines the upstream build version with an import revision so that
  changes to the derivation trigger a re-import (raw files are cached per build).
- Stable ski-area IDs are derived from upstream sources (`osm-relation-6940815`,
  `skimap-2700`) because OpenSkiData feature IDs are content hashes that change daily.
- Overpass is used only for layers OpenSkiData does not cover (huts/gastronomy, forests).

## Consequences
- + Fast, offline-capable search; no external call per search request.
- + Lifts/runs already assigned to ski areas, with elevation profiles.
- − Data freshness ≤ 1 day plus the OSM → OpenSkiData delay (a few days).
- − OpenSkiData formats are explicitly unstable; the adapter must validate input (zod) and
  fail the import gracefully, keeping the previous catalog.
- ODbL: derived databases that are distributed must be share-alike; attribution required.

## Alternatives Considered
- Overpass for everything: unreliable, slow for global name search, needs own clustering.
- OpenSkiMap vector tiles: direct use is not permitted by the terms of use.
- Bundling a static catalog file into the repo: stale data, ODbL share-alike on the repo.
