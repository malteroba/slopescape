# ADR-0022: Finer Regional Elevation Sources with GLO-30 Fallback

- **Status:** accepted; the BEV adapter, `CogRangeSource` and EPSG:3035 are superseded by [ADR-0046](0046-mapterhorn-elevation.md)
- **Date:** 2026-12-13

## Context
Copernicus GLO-30 ([ADR-0003](0003-copernicus-glo30-aws.md)) averages over ~30 m cells. Peaks, ridges and
steep steps narrower than two or three cells are missing: summits look rounded and lie too low, and the
slope angle is underestimated, so rock on steep ground (FR-FEAT-009) appears too rarely. In Obertauern
(≈ 9 × 6 km) the grid already has the native GLO-30 resolution (435 × 197 samples); the loss is in the data.

Several countries publish much finer terrain models under open licences. The first one is the Austrian
**BEV ALS-DTM** (airborne laser scanning, 1 m, CC BY 4.0, see [05-data-sources.md §1a](../05-data-sources.md)):
55 Cloud Optimized GeoTIFF tiles of 50 × 50 km in EPSG:3035 with overviews (2, 4, …, 256 m), each ≈ 12 GB,
served with HTTP range requests. Probed 2026-12-13 for Obertauern: one tile covers the area, a 512² window at
1 m reads in ≈ 0.7 s. Others can follow (swissALTI3D, Bavarian DGM1, …).

Mixing sources inside one region would show seams: a 1 m and a 30 m model differ in detail, and a DTM (bare
ground) lies below a DSM (with forests and buildings) in wooded areas.

## Decision
- **Port `ElevationSource`** (backend, replaces `ElevationTileSource` as the dependency of
  `GetTerrainUseCase`): `id`, `attribution`, `verticalDatum`, `nativeResolution` (`{ arcSec }` for geographic rasters such as GLO-30,
  `{ metres }` for projected ones such as BEV), and
  `readRegion(bbox, target: GridSpec): Promise<ElevationGrid | undefined>` – the elevations of the whole
  target grid, or `undefined` if the source does not cover **every** sample of the bbox with valid data.
- **Sources in priority order**, finest first, configured by `ELEVATION_SOURCES` (default
  `bev-als-dtm,copernicus-glo30`; `copernicus-glo30` must be last). `GetTerrainUseCase` computes the target grid per source (native resolution
  capped by `RegionLimits` / `maxSize`) and uses the **first source that covers the region completely**.
  GLO-30 is last and always answers (ocean and missing tiles filled with 0 m as before). **Sources are never
  mixed within one region**: one region, one model, no breaks in detail.
- Coverage is decided per source in its adapter, cheaply first: a declared extent (bbox outside → `undefined`
  without a request), then the tiles (a missing tile → `undefined`), then the data (any NoData sample in the
  bbox → `undefined`). Read errors of a finer source are logged and also yield `undefined` (fallback).
- **Reprojection in the domain:** EPSG:3035 (ETRS89 / LAEA Europe, ellipsoidal formulas) as a pure
  projection, and `resampleProjected(raster, projection, target)` sampling a projected raster bilinearly at the
  geographic cell centres of the target grid. Adapters only read rasters; further CRS are added as projections.
- **Overview choice:** the adapter reads the coarsest overview whose pixel size is ≤ the target spacing, so
  a 1024-sample grid of a 9 km region reads the 8 m overview, not 1 m.
- **`CogRangeSource` with a block cache:** COGs too large to download whole (BEV) are read with range
  requests through a geotiff source that caches fixed, aligned byte blocks (1 MiB) in `BlobCache`, key
  `<source>/<dataset version>/<tile>/<block>`; repeat and overlapping regions read from disk. One request at a
  time per host, `User-Agent` as for other providers. GLO-30 keeps its full-tile cache.
- **`CopernicusElevationSource`** wraps the existing tile logic (`DemTileId`, `mosaic`) behind the new port.
- **Contracts:** `TerrainHeaderDto.verticalDatum` becomes a string naming the source's datum; `source` and
  `attribution` name the chosen source. The binary format stays v1.
- **Frontend grid size:** `maxGridSize` rises from 512 to 1024 on desktop (≈ 9 m for Obertauern, ≈ 2.8 MB
  raw instead of 0.7 MB); phones stay at 512.

## Consequences
- + Regions inside Austria get 1 m data down to the grid limit: sharp ridges and peaks, true slope angles;
  Q9 (sharp peaks) is largely solved by data instead of invented geometry.
- + The ground is bare earth in DTM sources: no forest bumps under the canopy layer.
- + New countries need one adapter (or one config entry for a further COG with known tiling) and a
  projection if the CRS is new; the use case does not change.
- − Regions crossing a coverage border (e.g. a ski area on the Austrian border) stay on GLO-30 entirely.
- − A region at a coverage border may read data before it is rejected (NoData found); cached afterwards.
- − Neighbouring regions can come from different sources and look different in detail.
- − Larger terrain payloads and meshes on desktop; frame time and GPU memory to be measured (Q8).
- − The BEV publishes a new mosaic yearly under a new path; `BEV_ALS_DTM_URL` must be updated by hand (the
  dataset version is part of the cache key, so old blocks are not mixed in).
- Measured 2026-12-13, Obertauern at 1024 samples: BEV 1024 × 685 (≈ 9 m) in 4.2 s cold / 0.8 s warm, 13 MB of
  cached blocks; summits ≈ 10 m higher than in GLO-30 (2490 m vs. 2479 m).
- Follow-ups: further national sources.

## Alternatives Considered
- **Blend sources within a region** (finer where available, GLO-30 elsewhere, feathered seam): visible breaks
  in detail and height offsets between DTM and DSM; rejected by the maintainer.
- **Choose the source by country of the ski area:** the region box can reach beyond the country; the data
  itself decides coverage more reliably.
- **Download whole BEV tiles like GLO-30:** ≈ 12 GB per tile, unsuitable.
- **Preprocess Austria into our own tiles** (import job like ADR-0020): fastest reads, but ~hundreds of GB and
  a yearly re-import; the COGs already offer what we need.
- **Sharpen GLO-30** (upsampling + sharpening filter) or detect peaks from its shape: invents detail, peaks
  stay too low.
