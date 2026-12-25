# ADR-0004: Server-side Terrain Processing with a Binary Transfer Format

- **Status:** accepted
- **Date:** 2026-12-10

## Context
DEM tiles cover 1° × 1° (~3600² Float32 samples, tens of MB). A ski region needs only a
few hundred samples per axis. GeoTIFF decoding, tile mosaicking and resampling in the browser
would be slow and duplicate network traffic for every user.

## Decision
The backend reads, mosaics, clips, resamples and caches DEM data and sends a compact
binary payload (`SKTR`: small JSON header + height grid, see [04-api.md](../04-api.md)). The heights were Float32 in v1;
since v2 they are integer steps ([ADR-0047](0047-terrain-heights-in-steps.md)), so the sizes below are outdated.
The codec is shared through `packages/contracts`.

## Consequences
- + Default region payload ≈ 360 × 378 × 4 B ≈ 545 kB. Float32 elevations compress poorly: measured
  2026-12-15 (GLO-30, Ski Arlberg 900 × 432) 1.56 MB raw, 1.33 MB br, 1.34 MB gzip (−14 %); compression is
  enabled for the content type explicitly (mime-db does not know it).
- + Browser only decodes a small array → instant.
- + Server-side caching benefits all clients.
- − Needs a running backend (no pure static hosting).

## Alternatives Considered
- Browser reads COG directly: no backend, but heavier client, CORS/latency issues.
- Terrain-RGB PNG tiles: more complex stitching.
- JSON arrays: 3–5× larger, slow parsing.
- Offline preprocessing only: incompatible with interactive region selection (M3).
